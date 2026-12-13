"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShoppingBag } from "lucide-react";
import { api, displayAmount, type Mode, type Translate } from "@/lib/api";
import { Brand, Empty, Qr } from "./shared";
import { Button } from "./ui/button";

type Product = { id: string; name: string; category: string; amount: string; image: string | null; available: number | null };
type Catalog = { mode: Mode; checkout_ready: boolean; name: string; description: string; products: Product[]; logo: string | null };

function zatoshis(amount: string) {
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole) * 100000000n + BigInt(fraction.padEnd(8, "0"));
}

export function Storefront({ id, t }: { id: string; t: Translate }) {
  const router = useRouter();
  const [catalog, setCatalog] = useState<Catalog>();
  const [cart, setCart] = useState<Record<string, number>>({});
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [promotion, setPromotion] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<{body: string; key: string}>();
  const [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    setUrl(window.location.href);
    api<Catalog>(`storefront/${id}`).then(data => { if (active) setCatalog(data); },
      failure => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [id]);
  const products = catalog?.products ?? [];
  const categories = [...new Set(products.map(product => product.category).filter(Boolean))];
  const visible = products.filter(product => (!category || product.category === category) &&
    product.name.toLowerCase().includes(search.trim().toLowerCase()));
  const selected = products.filter(product => cart[product.id] > 0);
  const total = selected.reduce((sum, product) => sum + zatoshis(product.amount) * BigInt(cart[product.id]), 0n);
  const totalZec = `${total / 100000000n}.${String(total % 100000000n).padStart(8, "0").replace(/0+$/, "")}`.replace(/\.$/, "");

  return <main className="storefront">
    <Link href="/"><Brand/></Link>
    {error && <p role="alert" className="callout error">{error}</p>}
    {!catalog ? !error && <div className="skeleton" style={{height: 220}}/> : <>
      <header className="surface store-hero"><div>{catalog.logo && <img className="store-logo" src={catalog.logo} alt=""/>}
        <span className="mode-pill">{catalog.mode === "demo" ? "Demo Mode" : "Zcash Testnet"}</span><h1>{catalog.name}</h1><p>{catalog.description}</p></div>
        {url && <Qr value={url} label={t("Store QR", "QR-код магазина")}/>}</header>
      <div className="action-row">
        <input type="search" value={search} onChange={e => setSearch(e.target.value)} aria-label={t("Search products", "Поиск товаров")} placeholder={t("Search products", "Поиск товаров")}/>
        <select value={category} onChange={e => setCategory(e.target.value)} aria-label={t("Category", "Категория")}>
          <option value="">{t("All categories", "Все категории")}</option>{categories.map(value => <option key={value}>{value}</option>)}</select>
      </div>
      {visible.length ? <div className="catalog-grid">{visible.map(product => <article className="surface form-card" key={product.id}>
        {product.image ? <img className="product-image" src={product.image} alt={product.name} loading="lazy"/> : <span className="icon-box gold"><ShoppingBag size={20}/></span>}
        <h2>{product.name}</h2><p>{product.category}</p><strong>{displayAmount(product.amount, 2)} ZEC</strong>
        {product.available !== null && <small>{product.available} {t("available", "в наличии")}</small>}
        <Button disabled={busy || (cart[product.id] ?? 0) >= Math.min(99,product.available ?? 99) || (selected.length >= 30 && !cart[product.id])}
          onClick={() => setCart(current => ({...current, [product.id]: (current[product.id] ?? 0) + 1}))}>{t("Add to cart", "Добавить в корзину")}</Button>
      </article>)}</div> : <Empty title={t("No products found", "Товары не найдены")}/>}
      <section className="surface form-card">
        <h2>{t("Shopping cart", "Корзина")}</h2>
        {selected.length === 0 && <Empty title={t("Your cart is empty", "Корзина пуста")}/>}
        {selected.map(product => <div className="list-row" key={product.id}><strong>{product.name}</strong>
          <div className="action-row"><Button aria-label={t(`Remove one ${product.name}`, `Убрать один товар: ${product.name}`, `${product.name} санын біреуге азайту`)} disabled={busy}
            onClick={() => setCart(current => ({...current, [product.id]: current[product.id] - 1}))}>−</Button><span>{cart[product.id]}</span>
            <Button aria-label={t(`Add one ${product.name}`, `Добавить один товар: ${product.name}`, `${product.name} санын біреуге арттыру`)} disabled={busy || cart[product.id] >= Math.min(99,product.available ?? 99)}
              onClick={() => setCart(current => ({...current, [product.id]: current[product.id] + 1}))}>+</Button></div>
        </div>)}
        {selected.length > 0 && <><label>{t("Discount code", "Промокод")}<input value={promotion} disabled={busy} maxLength={32} onChange={e => setPromotion(e.target.value)}/></label>
          <div className="list-row"><strong>{t("Subtotal", "Подытог")} · {displayAmount(totalZec, 2)} ZEC</strong>
          <Button variant="solid" disabled={busy || !catalog.checkout_ready} onClick={async () => {
            const body = {mode: catalog.mode, lines: selected.map(product => ({product_id: product.id, quantity: cart[product.id]})), promotion:promotion.trim() || undefined};
            const signature = JSON.stringify(body);
            const key = attempt?.body === signature ? attempt.key : crypto.randomUUID();
            setAttempt({body:signature, key}); setBusy(true); setError("");
            try {
              const order = await api<{public_id: string}>(`storefront/${id}/orders`, body, {"Idempotency-Key": key});
              router.push(`/checkout/${order.public_id}`);
            } catch (failure) { setError((failure as Error).message); setBusy(false); }
          }}>{catalog.mode === "demo" ? t("Continue to Demo checkout", "Перейти к демо-оплате") : t("Continue to Testnet checkout", "Перейти к оплате в Testnet", "Сынақ желісіндегі төлемге өту")}</Button></div>
          {!catalog.checkout_ready && <p role="status">{t("Testnet checkout is temporarily unavailable. Contact the store.", "Оплата в Testnet временно недоступна. Свяжитесь с магазином.", "Сынақ желісіндегі төлем уақытша қолжетімсіз. Дүкенге хабарласыңыз.")}</p>}</>}
      </section>
    </>}
  </main>;
}
