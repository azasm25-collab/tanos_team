"use client";

import { useEffect, useState } from "react";

export function Connectivity() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("offline", update);
    window.addEventListener("online", update);
    return () => {
      window.removeEventListener("offline", update);
      window.removeEventListener("online", update);
    };
  }, []);
  return offline && <div className="offline-banner" role="alert">
    <span lang="en">Offline · Payment status unavailable</span>
    <span lang="ru">Нет соединения · Статусы платежей недоступны</span>
    <span lang="kk">Байланыс жоқ · Төлем күйі қолжетімсіз</span>
  </div>;
}
