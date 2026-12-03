"use client";

import Link from "next/link";
import { useState } from "react";
import { CalendarDays, CheckCircle2, Scissors, XCircle } from "lucide-react";

type RequestRow = {
  id: string;
  status: string;
  customer_name: string | null;
  city: string | null;
  district: string | null;
  height_cm: number | null;
  fabric_color: string | null;
  requested_meters: number | string | null;
  garment_type: string | null;
  details: string;
  measurement_profile_id: string | null;
  appointment_at: string | null;
  appointment_note: string | null;
  quote_status: "pending" | "accepted" | "rejected";
  fabric_cost_egp: number | string | null;
  tailoring_price_egp: number | string | null;
  additional_services_egp: number | string | null;
  delivery_fee_egp: number | string | null;
  quote_total_egp: number | string | null;
  quote_notes: string | null;
  quoted_at: string | null;
  customer_response_at: string | null;
  estimated_completion_date: string | null;
  created_at: string;
  tailors: { name_ar: string; specialties: string[] | null } | { name_ar: string; specialties: string[] | null }[] | null;
};

const statusLabels: Record<string, string> = { new: "جديد", reviewing: "قيد المراجعة", quoted: "تم التسعير", accepted: "مقبول", in_progress: "قيد التنفيذ", completed: "مكتمل", cancelled: "ملغي" };
const quoteLabels = { pending: "في انتظار ردك", accepted: "تم قبول العرض", rejected: "تم رفض العرض" };
const money = (value: number | string | null) => value == null ? "—" : `${Number(value).toLocaleString("ar-EG")} ج.م`;
const date = (value: string) => new Date(value).toLocaleString("ar-EG", { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" });

export default function TailoringRequestList({ initial }: { initial: RequestRow[] }) {
  const [requests, setRequests] = useState(initial);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");

  const respond = async (requestId: string, action: "accepted" | "rejected") => {
    setBusy(requestId); setMessage("");
    const response = await fetch("/api/tailoring-requests", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ requestId, action }) });
    const payload = await response.json().catch(() => ({}));
    setBusy("");
    if (!response.ok) return setMessage(payload.error || "تعذر حفظ ردك على العرض");
    setRequests((current) => current.map((item) => item.id === requestId ? { ...item, quote_status: action, status: action === "accepted" ? "accepted" : "cancelled" } : item));
    setMessage(action === "accepted" ? "تم قبول العرض. سيتواصل معك الفريق لتأكيد الخطوة التالية." : "تم رفض العرض. يمكنك فتح محادثة جديدة إذا رغبتِ في تعديل التفاصيل.");
  };

  return <div className="tailoring-request-list">{message && <p className="form-success-inline" role="status">{message}</p>}{requests.map((request) => { const tailor = Array.isArray(request.tailors) ? request.tailors[0] : request.tailors; return <article key={request.id} className="tailoring-request-card"><div className="tailoring-request-head"><span className="tailoring-request-icon"><Scissors aria-hidden="true" /></span><div><strong>{request.garment_type || "قطعة مخصصة"}</strong><small>{date(request.created_at)}</small></div><b className={`request-status ${request.status}`}>{statusLabels[request.status] || request.status}</b></div><div className="tailoring-request-details"><span><b>القماش</b>{request.fabric_color || "لم يحدد"} · {request.requested_meters || "—"} متر</span><span><b>الطول</b>{request.height_cm ? `${request.height_cm} سم` : "—"}</span><span><b>العنوان</b>{request.city || "—"}، {request.district || "—"}</span>{tailor && <span><b>الخيّاطة</b>{tailor.name_ar}</span>}{request.appointment_at && <span><b><CalendarDays aria-hidden="true" /> الموعد المقترح</b>{date(request.appointment_at)}</span>}</div><p>{request.details}</p>{request.quote_total_egp != null && <div className="tailoring-quote"><div><p className="eyebrow">عرض السعر</p><strong>{money(request.quote_total_egp)}</strong><span>{quoteLabels[request.quote_status]}</span></div><div className="tailoring-quote-lines"><span>القماش <b>{money(request.fabric_cost_egp)}</b></span><span>التفصيل <b>{money(request.tailoring_price_egp)}</b></span><span>خدمات إضافية <b>{money(request.additional_services_egp)}</b></span><span>التوصيل <b>{money(request.delivery_fee_egp)}</b></span></div>{request.quote_notes && <p className="quote-note">{request.quote_notes}</p>}{request.estimated_completion_date && <p className="quote-note">موعد الإنجاز المتوقع: {new Date(`${request.estimated_completion_date}T12:00:00`).toLocaleDateString("ar-EG", { timeZone: "Africa/Cairo" })}</p>}{request.quote_status === "pending" && <div className="quote-actions"><button className="primary" type="button" disabled={busy === request.id} onClick={() => void respond(request.id, "accepted")}><CheckCircle2 aria-hidden="true" /> قبول العرض</button><button className="text-button" type="button" disabled={busy === request.id} onClick={() => void respond(request.id, "rejected")}><XCircle aria-hidden="true" /> رفض العرض</button></div>}</div>}<Link href={`/messages?tailoringRequestId=${request.id}`} className="text-button tailoring-message-link">تواصلي مع الفريق بخصوص الطلب ←</Link></article>; })}</div>;
}
