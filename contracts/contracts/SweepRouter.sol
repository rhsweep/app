// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

interface IWETH {
    function withdraw(uint256 amount) external;
}

interface IUniversalRouter {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}

interface IPonsFactory {
    struct LaunchedToken {
        address token;
        address curve;
        address deployer;
        address creatorFeeRecipient;
        address pairToken;
        uint256 graduationThreshold;
        uint24 poolFee;
        int24 tickSpacing;
        uint16 creatorTaxBps;
        bool buybackEnabled;
        uint8 phase;
        uint256 sweptQuote;
        uint256 sweptTokens;
        uint256 sweptAt;
        bool exists;
    }

    function getLaunchedToken(address token) external view returns (LaunchedToken memory);
}

interface IPonsCurve {
    function sell(uint256 amountIn, uint256 minOut, address to) external returns (uint256);
}

/// @title RH Sweep router
/// @notice Sells many small token balances to ETH in one transaction and pays a small fee.
///
/// How it stays non-custodial:
///  - It only ever moves tokens of `msg.sender`, pulled with that wallet's own exact approvals.
///  - It holds nothing between transactions: every step either turns the token into ETH or sends
///    the token back, and all ETH goes out at the end of the same call.
///  - The owner cannot touch a user's tokens. The owner can only change the treasury, change the
///    fee up to a hard cap of 1%, pause new sweeps, and rescue things sent here by mistake.
///    The list of Pons factories (which decides which curves may receive tokens) is fixed at deploy.
///  - One bad route never blocks the rest: a failed step is undone and its token returned.
contract SweepRouter is Ownable2Step, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    /// @notice How a step sells its token.
    /// UniversalRouter: the token is sent to the Uniswap Universal Router, which runs `commands`
    ///   with its own balance (payerIsUser = false) and must send ETH or WETH back to this contract.
    /// PonsCurve: the token is sold on its Pons bonding curve (ETH-quoted curves only). The curve
    ///   must be the one a Pons factory lists for that token.
    /// Unwrap: the token is WETH and is simply unwrapped.
    enum Venue {
        UniversalRouter,
        PonsCurve,
        Unwrap
    }

    struct Step {
        address token;
        uint256 amount; // amount to pull from the user (exact approval expected)
        Venue venue;
        uint256 minOut; // minimum ETH this step must produce, or it is skipped and refunded
        bytes commands; // UniversalRouter only
        bytes[] inputs; // UniversalRouter only
        address curve; // PonsCurve only
    }

    uint16 public constant MAX_FEE_BPS = 100; // 1% hard cap
    address public constant ETH_QUOTE = address(0);

    IWETH public immutable weth;
    IUniversalRouter public immutable universalRouter;

    address public treasury;
    uint16 public feeBps;
    address[] internal _ponsFactories;

    event Swept(address indexed user, uint256 steps, uint256 skipped, uint256 ethOut, uint256 fee);
    event StepSkipped(address indexed user, address indexed token, uint256 amount, bytes reason);
    event FeePaid(address indexed user, uint256 amount, bytes32 indexed tag);
    event TreasurySet(address treasury);
    event FeeSet(uint16 feeBps);

    error OnlySelf();
    error ZeroAddress();
    error FeeTooHigh();
    error Expired();
    error BelowMinOut(uint256 out, uint256 minOut);
    error StepBelowMin(uint256 out, uint256 minOut);
    error UnknownCurve();
    error NotEthQuoted();
    error NotWeth();
    error EthSendFailed();

    constructor(
        address owner_,
        address weth_,
        address universalRouter_,
        address treasury_,
        uint16 feeBps_,
        address[] memory ponsFactories_
    ) Ownable(owner_) {
        if (weth_ == address(0) || universalRouter_ == address(0) || treasury_ == address(0)) revert ZeroAddress();
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        weth = IWETH(weth_);
        universalRouter = IUniversalRouter(universalRouter_);
        treasury = treasury_;
        feeBps = feeBps_;
        for (uint256 i; i < ponsFactories_.length; ++i) {
            if (ponsFactories_[i] == address(0)) revert ZeroAddress();
            _ponsFactories.push(ponsFactories_[i]);
        }
    }

    // ------------------------------------------------------------------ user actions

    /// @notice Sell `steps` tokens of msg.sender to ETH. ETH minus the fee goes to msg.sender.
    /// @param minTotalOut minimum ETH the caller must receive after the fee, or everything reverts.
    function sweep(Step[] calldata steps, uint256 minTotalOut, uint256 deadline)
        external
        nonReentrant
        whenNotPaused
        returns (uint256 userOut)
    {
        if (block.timestamp > deadline) revert Expired();

        // 0. what this contract already held of each token (only sent here by mistake): never paid out to a sweeper
        uint256[] memory base = new uint256[](steps.length);
        for (uint256 i; i < steps.length; ++i) base[i] = IERC20(steps[i].token).balanceOf(address(this));

        // 1. pull every token first (measure what arrived: some tokens take a transfer tax)
        uint256[] memory received = new uint256[](steps.length);
        for (uint256 i; i < steps.length; ++i) {
            IERC20 t = IERC20(steps[i].token);
            uint256 before = t.balanceOf(address(this));
            t.safeTransferFrom(msg.sender, address(this), steps[i].amount);
            received[i] = t.balanceOf(address(this)) - before;
        }

        // 2. sell step by step; a failed step is undone as a whole and its token returned
        uint256 totalOut = 0;
        uint256 skipped = 0;
        for (uint256 i; i < steps.length; ++i) {
            try this.runStep(steps[i], received[i], deadline) returns (uint256 out) {
                totalOut += out;
            } catch (bytes memory reason) {
                ++skipped;
                emit StepSkipped(msg.sender, steps[i].token, received[i], reason);
            }
        }
        // anything of the user's still here (failed steps, unused remainders) goes back to the user
        for (uint256 i; i < steps.length; ++i) {
            uint256 bal = IERC20(steps[i].token).balanceOf(address(this));
            if (bal > base[i]) IERC20(steps[i].token).safeTransfer(msg.sender, bal - base[i]);
        }

        // 3. fee, then everything else to the user
        uint256 fee = (totalOut * feeBps) / 10_000;
        userOut = totalOut - fee;
        if (userOut < minTotalOut) revert BelowMinOut(userOut, minTotalOut);
        if (fee > 0) _sendEth(treasury, fee);
        if (userOut > 0) _sendEth(msg.sender, userOut);
        emit Swept(msg.sender, steps.length, skipped, totalOut, fee);
    }

    /// @notice Pay the service fee for claims that go straight to the user's wallet (Pons escrow,
    /// Uniswap fees). Sent as the last call of the same batch; the amount is shown before signing.
    function payFee(bytes32 tag) external payable {
        emit FeePaid(msg.sender, msg.value, tag);
        if (msg.value > 0) _sendEth(treasury, msg.value);
    }

    // ------------------------------------------------------------------ one step (self-call only)

    /// @dev External so `sweep` can try/catch it; a revert undoes this step only.
    function runStep(Step calldata s, uint256 amount, uint256 deadline) external returns (uint256 out) {
        if (msg.sender != address(this)) revert OnlySelf();
        uint256 ethBefore = address(this).balance;
        uint256 wethBefore = IERC20(address(weth)).balanceOf(address(this));

        if (s.venue == Venue.Unwrap) {
            if (s.token != address(weth)) revert NotWeth();
            // WETH counted below through the WETH delta
        } else if (s.venue == Venue.PonsCurve) {
            _checkCurve(s.token, s.curve);
            IERC20(s.token).forceApprove(s.curve, amount);
            // the ETH delta below is the source of truth, not the curve's return value
            IPonsCurve(s.curve).sell(amount, s.minOut, address(this));
            IERC20(s.token).forceApprove(s.curve, 0);
        } else {
            IERC20(s.token).safeTransfer(address(universalRouter), amount);
            universalRouter.execute(s.commands, s.inputs, deadline);
        }

        // turn any WETH that came back (or the WETH being swept) into ETH
        uint256 wethNow = IERC20(address(weth)).balanceOf(address(this));
        uint256 wethGain = s.venue == Venue.Unwrap ? amount : wethNow - wethBefore;
        if (wethGain > 0) weth.withdraw(wethGain);

        out = address(this).balance - ethBefore;
        if (out < s.minOut) revert StepBelowMin(out, s.minOut);
    }

    function _checkCurve(address token, address curve) internal view {
        for (uint256 i; i < _ponsFactories.length; ++i) {
            try IPonsFactory(_ponsFactories[i]).getLaunchedToken(token) returns (IPonsFactory.LaunchedToken memory l) {
                if (l.exists && l.curve == curve) {
                    if (l.pairToken != ETH_QUOTE) revert NotEthQuoted();
                    return;
                }
            } catch {}
        }
        revert UnknownCurve();
    }

    // ------------------------------------------------------------------ admin

    function setTreasury(address t) external onlyOwner {
        if (t == address(0)) revert ZeroAddress();
        treasury = t;
        emit TreasurySet(t);
    }

    function setFeeBps(uint16 bps) external onlyOwner {
        if (bps > MAX_FEE_BPS) revert FeeTooHigh();
        feeBps = bps;
        emit FeeSet(bps);
    }

    function ponsFactories() external view returns (address[] memory) {
        return _ponsFactories;
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Return tokens or ETH sent here by mistake. Cannot run during a sweep (nonReentrant),
    /// so it can never touch tokens that are in the middle of being sold.
    function rescue(address token, address to, uint256 amount) external onlyOwner nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (token == address(0)) _sendEth(to, amount);
        else IERC20(token).safeTransfer(to, amount);
    }

    // ------------------------------------------------------------------ internals

    function _sendEth(address to, uint256 amount) internal {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert EthSendFailed();
    }

    /// @dev ETH arrives from WETH.withdraw, the Universal Router and Pons curves.
    receive() external payable {}
}
