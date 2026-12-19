import { Footer, Nav, PageTitle } from "@/components/Chrome";
import { Pin } from "@/components/Icons";
import { CATEGORIES } from "@/lib/nav";

export const metadata = { title: "Tools — RH Sweep", description: "Every RH Sweep tool for Robinhood Chain: creator fees, LP fees, dust to ETH, stuck withdrawals, approvals, bulk send and more." };

export default function Tools() {
  return (
    <div className="wrap app">
      <Nav />
      <PageTitle title="Tools" back="/" />
      {CATEGORIES.map((c) => (
        <section key={c.name} className="cat">
          <h2>{c.name}</h2>
          <p>{c.blurb}</p>
          {c.tools.map((t) => (
            <a key={t.slug} className="trow" href={t.href}>
              <Pin name={t.icon} color={t.color} />
              <span><b>{t.name}{t.soon && <em className="soon">{t.soon}</em>}</b><small>{t.short}</small></span>
            </a>
          ))}
        </section>
      ))}
      <Footer />
    </div>
  );
}
