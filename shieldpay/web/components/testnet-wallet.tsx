"use client";

import { useState } from "react";
import { api, copy, type Translate } from "@/lib/api";
import type { Snapshot, Draft } from "@/wallet/transparent";
import { Qr } from "./shared";
import { Button } from "./ui/button";

const loadSigner = () => import("@/wallet/transparent");
const taz = (value: number) => (value / 100000000).toFixed(8) + " TAZ";
type Wallet = { address: string; key: string; network: string };
type Props = {balanceHidden: boolean; t: Translate; notify: (message:string,error?:boolean)=>void};

export function TestnetWallet({ t, notify, balanceHidden }: Props) {
  const [wallet, setWallet] = useState<Wallet>();
  const [busy, setBusy] = useState(false);
  const [balance, setBalance] = useState<{value:number; height:number}>();
  const [draft, setDraft] = useState<Draft>();
  const [last, setLast] = useState<{id:string; accepted:boolean}>();
  const [error, setError] = useState("");

  async function run(action:()=>Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await action(); }
    catch (e) { setError(e instanceof Error ? e.message : "Testnet error"); }
    finally { setBusy(false); }
  }

  async function refresh(w:Wallet) {
    setBalance(undefined);
    const signer = await loadSigner();
    const snapshot = await api<Snapshot>("wallet/testnet/coins", { address:w.address });
    const coins = signer.spendable(snapshot, w.address);
    setBalance({value: coins.reduce((sum,c)=>sum+c.value,0), height:snapshot.height});
    return snapshot;
  }

  async function open(file?:File) {
    const signer = await loadSigner();
    let w: Wallet;
    if (file) {
      if (file.size > 1024) throw Error("Invalid .taz file");
      const data = JSON.parse(await file.text());
      if (data.network !== "Zcash Testnet" || typeof data.key !== "string" ||
          signer.address(data.key) !== data.address) throw Error("Invalid .taz wallet");
      w = data;
    } else {
      const key = signer.createKey();
      w = {key, address:signer.address(key), network:"Zcash Testnet"};
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([JSON.stringify(w)], {type:"application/octet-stream"}));
      link.download = "shieldpay-" + w.address + ".taz";
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href), 30000);
    }
    setWallet(w);
    await refresh(w);
  }

  return <section className="surface form-card max-form">
    <h2>Zcash Testnet · TAZ</h2>
    <p className="callout">{t("Transparent wallet. Addresses and amounts are public. Test coins only.",
      "Прозрачный кошелёк. Адреса и суммы видны в сети. Только тестовые монеты.")}</p>
    {!wallet ? <>
      <p>{t("Creating a wallet downloads an unencrypted .taz key file. Keep it private and check that it was saved before funding. Reopen it to access your coins.",
        "При создании скачается файл ключа .taz без пароля. До пополнения убедитесь, что он сохранён. Не передавайте его другим. Для доступа к монетам откройте файл снова.")}</p>
      <Button variant="solid" disabled={busy} onClick={()=>run(()=>open())}>{t("Create and save wallet","Создать и сохранить кошелёк")}</Button>
      <label>{t("Open a .taz file on this device","Открыть файл .taz на этом устройстве")}
        <input type="file" accept=".taz" disabled={busy} onChange={e=>{
          const file=e.target.files?.[0]; e.target.value="";
          if(file) void run(()=>open(file));
        }}/>
      </label>
    </> : <>
      <div className="action-row">
        <Button disabled={busy} onClick={()=>run(async()=>{ setDraft(undefined); await refresh(wallet); })}>{t("Refresh","Обновить")}</Button>
        <Button disabled={busy} onClick={()=>{setWallet(undefined);setDraft(undefined);setLast(undefined);setBalance(undefined);setError("");}}>{t("Close wallet","Закрыть кошелёк")}</Button>
      </div>
      {balance && <div><strong className="big-number">{balanceHidden ? "•••• TAZ" : taz(balance.value)}</strong>
        <p>{t("Confirmed outputs at block","Подтверждённые выходы на блоке")} {balance.height} · testnet.zec.rocks</p></div>}
      <h3>{t("Receive","Получить")}</h3>
      <Qr value={"zcash:"+wallet.address} label="Zcash Testnet"/>
      <code style={{overflowWrap:"anywhere"}}>{wallet.address}</code>
      <Button onClick={()=>run(async()=>{await copy(wallet.address); notify(t("Copied","Скопировано"));})}>{t("Copy address","Скопировать адрес")}</Button>
      <h3>{t("Send","Отправить")}</h3>
      {!draft && !last && <form onSubmit={e=>{
        e.preventDefault();
        const fields=new FormData(e.currentTarget);
        void run(async()=>{
          const snapshot=await refresh(wallet);
          const signer=await loadSigner();
          setDraft(signer.prepare(wallet.key,snapshot,String(fields.get("to")).trim(),String(fields.get("amount")).trim().replace(",",".")));
        });
      }}>
        <label>{t("Recipient","Получатель")}<input name="to" required placeholder="tm…" disabled={busy} autoComplete="off"/></label>
        <label>{t("Amount","Сумма")} (TAZ)<input name="amount" required inputMode="decimal" placeholder="0.0005" disabled={busy}/></label>
        <Button type="submit" variant="solid" disabled={busy}>{t("Review payment","Проверить перевод")}</Button>
      </form>}
      {draft && <div className="checkout-controls">
        <code style={{overflowWrap:"anywhere"}}>{draft.target}</code>
        <p>{taz(draft.amount)} · {t("Fee","Комиссия")} {taz(draft.fee)}</p>
        <strong>{t("Total","Итого")} {taz(draft.amount+draft.fee)}</strong>
        <Button disabled={busy} onClick={()=>setDraft(undefined)}>{t("Cancel","Отмена")}</Button>
        <Button disabled={busy} variant="solid" onClick={()=>run(async()=>{
          setLast({id:draft.id,accepted:false});
          setDraft(undefined);
          await api("wallet/testnet/broadcast",{raw:draft.raw});
          setLast({id:draft.id,accepted:true});
          setBalance(undefined);
        })}>{t("Confirm and broadcast","Подтвердить и отправить")}</Button>
      </div>}
      {last && <div role="status">
        <p>{last.accepted ? t("Submitted. Wait for a block, then refresh.","Отправлено в сеть. Дождитесь блока и обновите баланс.") :
          t("Submission not confirmed. Check the TXID before retrying.","Отправка не подтверждена. Проверьте TXID перед повтором.")}</p>
        <code style={{overflowWrap:"anywhere"}}>{last.id}</code>
        <Button disabled={busy} onClick={()=>setLast(undefined)}>{t("New payment","Новый перевод")}</Button>
      </div>}
    </>}
    {busy && <p role="status">{t("Working…","Обработка…")}</p>}
    {error && <p className="callout error" role="alert">{error}</p>}
  </section>;
}
