// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract MockToken is ERC20 {
    uint16 public taxBps;

    constructor(string memory n, uint16 tax) ERC20(n, n) {
        taxBps = tax;
    }

    function mint(address to, uint256 a) external {
        _mint(to, a);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (taxBps > 0 && from != address(0) && to != address(0)) {
            uint256 tax = (value * taxBps) / 10_000;
            super._update(from, address(0xdead), tax);
            value -= tax;
        }
        super._update(from, to, value);
    }
}

contract MockWETH is ERC20 {
    constructor() ERC20("WETH", "WETH") {}

    function deposit() external payable {
        _mint(msg.sender, msg.value);
    }

    function withdraw(uint256 a) external {
        _burn(msg.sender, a);
        (bool ok,) = msg.sender.call{value: a}("");
        require(ok);
    }

    receive() external payable {
        _mint(msg.sender, msg.value);
    }
}

/// Fake Universal Router: inputs[0] = abi.encode(token, ethOut, payWeth, fail).
/// It keeps whatever token it was sent and pays `ethOut` back to the caller as ETH or WETH.
contract MockUniversalRouter {
    MockWETH public weth;

    constructor(MockWETH w) {
        weth = w;
    }

    function execute(bytes calldata, bytes[] calldata inputs, uint256) external payable {
        (address token, uint256 ethOut, bool payWeth, bool fail) = abi.decode(inputs[0], (address, uint256, bool, bool));
        require(!fail, "route failed");
        require(IERC20(token).balanceOf(address(this)) > 0, "nothing received");
        if (payWeth) {
            weth.deposit{value: ethOut}();
            weth.transfer(msg.sender, ethOut);
        } else {
            (bool ok,) = msg.sender.call{value: ethOut}("");
            require(ok);
        }
    }

    receive() external payable {}
}

contract MockCurve {
    address public token;
    uint256 public price; // wei of ETH per whole token unit (1e18)

    constructor(address t, uint256 p) {
        token = t;
        price = p;
    }

    function sell(uint256 amountIn, uint256 minOut, address to) external returns (uint256 out) {
        IERC20(token).transferFrom(msg.sender, address(this), amountIn);
        out = (amountIn * price) / 1e18;
        require(out >= minOut, "slippage");
        (bool ok,) = to.call{value: out}("");
        require(ok);
    }

    receive() external payable {}
}

contract MockPonsFactory {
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

    mapping(address => LaunchedToken) internal _l;

    function set(address token, address curve, address pair) external {
        LaunchedToken storage l = _l[token];
        l.token = token;
        l.curve = curve;
        l.pairToken = pair;
        l.exists = true;
    }

    function getLaunchedToken(address token) external view returns (LaunchedToken memory) {
        return _l[token];
    }
}

/// Treasury that refuses ETH (to test the failure path).
contract RejectingTreasury {}
