"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { addLocalCartItem } from "@/lib/cart";

export default function ReorderButton({ orderId }: { orderId: string }) {
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const reorder = async () => {
    setBusy(true); setMessage("");
    const response = await fetch(`/api/orders/${orderId}/reorder`, { method: "POST" });
    const payload = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) return setMessage(payload.error || "تعذرت إعادة الطلب");
    (payload.data || []).forEach((item: Parameters<typeof addLocalCartItem>[0]) => addLocalCartItem(item));
    setMessage(payload.unavailable?.length ? "تمت إضافة المتاح فقط؛ بعض الأقمشة لم تعد متوفرة." : "تمت إضافة أقمشة الطلب إلى السلة.");
  };
  return <div className="reorder-action"><button className="primary" type="button" disabled={busy} onClick={() => void reorder}><RefreshCw aria-hidden="true" /> {busy ? "جاري التحقق..." : "إعادة شراء الأقمشة"}</button>{message && <small role="status">{message}</small>}</div>;
}
