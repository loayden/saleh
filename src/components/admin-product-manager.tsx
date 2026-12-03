"use client";

import { useMemo, useState } from "react";
import { Check, Eye, EyeOff, Package, Pencil, Search, ShieldCheck, Trash2, X } from "lucide-react";
import { supabase } from "@/lib/supabase";

type Product = {
  id: string;
  name_ar: string;
  name_en?: string | null;
  slug: string;
  fabric_type: string;
  price_egp: number | string;
  width_cm: number | null;
  colors: string[] | null;
  note: string | null;
  feel: string | null;
  image_url: string | null;
  gallery_urls?: string[];
  color_variants?: { name_ar: string; name_en?: string; meters: number | string; image_url?: string | null }[];
  garment_inspirations?: { name_ar: string; name_en: string; description_ar: string; image_url?: string | null }[];
  is_new_arrival: boolean;
  is_best_seller: boolean;
  offer_price_egp: number | string | null;
  offer_ends_at: string | null;
  material: string | null;
  weight_gsm: number | string | null;
  care_instructions: string | null;
  delivery_note: string | null;
  active: boolean;
  verified: boolean;
  inventory: { meters: number | string }[] | { meters: number | string } | null;
};

function stock(product: Product) {
  const value = Array.isArray(product.inventory) ? product.inventory[0]?.meters : product.inventory?.meters;
  return Number(value || 0);
}

async function uploadCatalogImages(files: File[]) {
  if (!files.length) return [];
  const client = supabase;
  if (!client) throw new Error("تخزين الصور غير متاح في هذا المتصفح.");
  const { data: { user } } = await client.auth.getUser();
  if (!user) throw new Error("سجّلي الدخول مرة أخرى لرفع الصور.");
  return Promise.all(files.map(async (file, index) => {
    if (!file.type.startsWith("image/") || file.size > 8 * 1024 * 1024) throw new Error("يجب أن تكون الصورة أقل من 8MB.");
    const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${user.id}/catalog/${Date.now()}-${crypto.randomUUID()}-${index}.${extension}`;
    const { error } = await client.storage.from("product-images").upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw new Error("تعذر رفع صورة من المعرض.");
    return client.storage.from("product-images").getPublicUrl(path).data.publicUrl;
  }));
}

export default function AdminProductManager({ initial }: { initial: Product[] }) {
  const [products, setProducts] = useState(initial);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState<Product | null>(null);
  const visible = useMemo(() => products.filter((product) => `${product.name_ar} ${product.slug} ${product.fabric_type}`.toLowerCase().includes(query.trim().toLowerCase())), [products, query]);

  const update = async (product: Product, action: string, meters?: number, color?: string) => {
    setBusy(`${product.id}:${action}`); setMessage("");
    const response = await fetch("/api/merchant/products", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId: product.id, action, meters, color }) });
    const payload = await response.json().catch(() => ({}));
    setBusy("");
    if (!response.ok) return setMessage(payload.error || "تعذر تحديث المنتج");
    setProducts((items) => items.map((item) => item.id === product.id ? { ...item, ...(action === "publish" || action === "unpublish" ? { active: action === "publish" } : {}), ...(action === "verify" || action === "unverify" ? { verified: action === "verify" } : {}), ...(action === "stock" ? { inventory: [{ meters: meters ?? 0 }] } : {}), ...(action === "color-stock" ? { inventory: [{ meters: Number(payload.totalMeters || 0) }], color_variants: (item.color_variants || []).map((variant) => variant.name_ar === color ? { ...variant, meters: meters ?? 0 } : variant) } : {}) } : item));
    setMessage("تم تحديث المنتج من قاعدة البيانات");
  };

  const saveEdit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing) return;
    setBusy(`${editing.id}:edit`); setMessage("");
    const form = new FormData(event.currentTarget);
    let galleryUrls: string[], colorVariants: NonNullable<Product["color_variants"]>, garmentInspirations: NonNullable<Product["garment_inspirations"]>;
    try {
      galleryUrls = String(form.get("galleryUrls") || "").split("\n").map((url) => url.trim()).filter((url) => url.startsWith("https://")).slice(0, 20);
      colorVariants = JSON.parse(String(form.get("colorVariants") || "[]"));
      garmentInspirations = JSON.parse(String(form.get("garmentInspirations") || "[]"));
      if (!Array.isArray(colorVariants) || !Array.isArray(garmentInspirations)) throw new Error("invalid arrays");
    } catch { setBusy(""); return setMessage("راجعي تنسيق JSON للألوان واقتراحات الخياطة."); }
    try {
      const galleryUploads = await uploadCatalogImages(form.getAll("galleryFiles").filter((value): value is File => value instanceof File && value.size > 0));
      const colorUploads = await uploadCatalogImages(form.getAll("colorFiles").filter((value): value is File => value instanceof File && value.size > 0));
      const garmentUploads = await uploadCatalogImages(form.getAll("garmentFiles").filter((value): value is File => value instanceof File && value.size > 0));
      galleryUrls = [...galleryUrls, ...galleryUploads].slice(0, 20);
      colorVariants = colorVariants.map((variant, index) => ({ ...variant, image_url: colorUploads[index] || variant.image_url || null }));
      garmentInspirations = garmentInspirations.map((garment, index) => ({ ...garment, image_url: garmentUploads[index] || garment.image_url || null }));
    } catch (caught) { setBusy(""); return setMessage(caught instanceof Error ? caught.message : "تعذر رفع الصور."); }
    const response = await fetch("/api/merchant/products", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId: editing.id, nameAr: form.get("nameAr"), nameEn: form.get("nameEn"), slug: form.get("slug"), fabricType: form.get("fabricType"), priceEgp: form.get("priceEgp"), meters: form.get("meters"), widthCm: form.get("widthCm"), colors: String(form.get("colors") || "").split(","), colorVariants, galleryUrls, garmentInspirations, note: form.get("note"), feel: form.get("feel"), imageUrl: form.get("imageUrl"), isNewArrival: form.get("isNewArrival") === "on", isBestSeller: form.get("isBestSeller") === "on", offerPriceEgp: form.get("offerPriceEgp"), offerEndsAt: form.get("offerEndsAt"), material: form.get("material"), weightGsm: form.get("weightGsm"), careInstructions: form.get("careInstructions"), deliveryNote: form.get("deliveryNote") }) });
    const payload = await response.json().catch(() => ({}));
    setBusy("");
    if (!response.ok) return setMessage(payload.error || "تعذر حفظ تعديل المنتج");
    const updated: Product = { ...editing, name_ar: String(form.get("nameAr") || ""), name_en: String(form.get("nameEn") || "") || null, slug: String(form.get("slug") || ""), fabric_type: String(form.get("fabricType") || ""), price_egp: Number(form.get("priceEgp")), width_cm: form.get("widthCm") ? Number(form.get("widthCm")) : null, colors: String(form.get("colors") || "").split(",").map((value) => value.trim()).filter(Boolean), color_variants: colorVariants, gallery_urls: galleryUrls, garment_inspirations: garmentInspirations, note: String(form.get("note") || "") || null, feel: String(form.get("feel") || "") || null, image_url: String(form.get("imageUrl") || "") || null, is_new_arrival: form.get("isNewArrival") === "on", is_best_seller: form.get("isBestSeller") === "on", offer_price_egp: form.get("offerPriceEgp") ? Number(form.get("offerPriceEgp")) : null, offer_ends_at: String(form.get("offerEndsAt") || "") || null, material: String(form.get("material") || "") || null, weight_gsm: form.get("weightGsm") ? Number(form.get("weightGsm")) : null, care_instructions: String(form.get("careInstructions") || "") || null, delivery_note: String(form.get("deliveryNote") || "") || null, inventory: [{ meters: colorVariants.length ? colorVariants.reduce((total, variant) => total + Number(variant.meters || 0), 0) : Number(form.get("meters")) }] };
    setProducts((items) => items.map((item) => item.id === editing.id ? updated : item));
    setEditing(null); setMessage("تم تعديل المنتج وحفظه في قاعدة البيانات");
  };

  const archive = async (product: Product) => {
    if (!window.confirm(`إيقاف نشر ${product.name_ar}؟`)) return;
    setBusy(`${product.id}:archive`); setMessage("");
    const response = await fetch("/api/merchant/products", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId: product.id }) });
    const payload = await response.json().catch(() => ({}));
    setBusy("");
    if (!response.ok) return setMessage(payload.error || "تعذر إيقاف المنتج");
    setProducts((items) => items.map((item) => item.id === product.id ? { ...item, active: false } : item));
    setMessage("تم إيقاف نشر المنتج بأمان");
  };

  return <section className="dashboard-panel admin-product-manager">
    <div className="panel-head"><div><p className="eyebrow">كتالوج حقيقي</p><h2>إدارة المنتجات والنشر</h2></div><span className="live-badge"><ShieldCheck aria-hidden="true" /> إدارة محمية</span></div>
    <div className="admin-product-search"><Search aria-hidden="true" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ابحثي بالاسم أو النوع أو الرابط" /></div>
    {message && <p className="form-success-inline" role="status">{message}</p>}
    {editing && <form className="admin-product-edit" onSubmit={saveEdit}>
      <div className="panel-head"><div><p className="eyebrow">تعديل مباشر</p><h3>{editing.name_ar}</h3></div><button type="button" className="admin-edit-close" onClick={() => setEditing(null)} aria-label="إغلاق التعديل"><X aria-hidden="true" /></button></div>
      <div className="admin-edit-grid">
        <label>اسم القماش<input name="nameAr" defaultValue={editing.name_ar} required /></label>
        <label>English name<input name="nameEn" defaultValue={editing.name_en || ""} dir="ltr" /></label>
        <label>الرابط المختصر<input name="slug" defaultValue={editing.slug} required pattern="[a-z0-9-]{2,100}" dir="ltr" /></label>
        <label>النوع<input name="fabricType" defaultValue={editing.fabric_type} required /></label>
        <label>السعر / متر<input name="priceEgp" type="number" min="0" step="0.01" defaultValue={editing.price_egp} required /></label>
        <label>المخزون بالمتر<input name="meters" type="number" min="0" step="0.5" defaultValue={stock(editing)} required /></label>
        <label>العرض بالسنتيمتر<input name="widthCm" type="number" min="1" step="1" defaultValue={editing.width_cm || ""} /></label>
        <label>الألوان مفصولة بفاصلة<input name="colors" defaultValue={editing.colors?.join(", ")} /></label>
        <label>رابط الصورة<input name="imageUrl" type="url" defaultValue={editing.image_url || ""} dir="ltr" /></label>
        <label>الخامة<input name="material" defaultValue={editing.material || ""} /></label>
        <label>الوزن GSM<input name="weightGsm" type="number" min="1" defaultValue={editing.weight_gsm || ""} /></label>
        <label>سعر العرض / متر<input name="offerPriceEgp" type="number" min="0" step="0.01" defaultValue={editing.offer_price_egp || ""} /></label>
        <label>نهاية العرض<input name="offerEndsAt" type="datetime-local" defaultValue={editing.offer_ends_at ? editing.offer_ends_at.slice(0, 16) : ""} /></label>
      </div>
      <label>معرض صور القماش — رابط HTTPS في كل سطر<textarea name="galleryUrls" defaultValue={(editing.gallery_urls || []).join("\n")} dir="ltr" /></label>
      <label>رفع صور أصلية للمعرض<input name="galleryFiles" type="file" accept="image/png,image/jpeg,image/webp" multiple /></label>
      <label>مخزون وصور كل لون — JSON<textarea name="colorVariants" defaultValue={JSON.stringify(editing.color_variants || [], null, 2)} dir="ltr" /></label>
      <label>صور الألوان بالترتيب نفسه لقائمة الألوان<input name="colorFiles" type="file" accept="image/png,image/jpeg,image/webp" multiple /></label>
      <label>اقتراحات الخياطة وصورها — JSON<textarea name="garmentInspirations" defaultValue={JSON.stringify(editing.garment_inspirations || [], null, 2)} dir="ltr" /></label>
      <label>صور إلهام القطع بالترتيب نفسه للاقتراحات<input name="garmentFiles" type="file" accept="image/png,image/jpeg,image/webp" multiple /></label>
      <label>الإحساس/الملمس<input name="feel" defaultValue={editing.feel || ""} /></label>
      <div className="merchant-checkboxes"><label><input name="isNewArrival" type="checkbox" defaultChecked={editing.is_new_arrival} /> وصول جديد</label><label><input name="isBestSeller" type="checkbox" defaultChecked={editing.is_best_seller} /> الأكثر مبيعاً</label></div>
      <label>تعليمات العناية<input name="careInstructions" defaultValue={editing.care_instructions || ""} /></label>
      <label>ملاحظة التوصيل<input name="deliveryNote" defaultValue={editing.delivery_note || ""} /></label>
      <label>ملاحظات<input name="note" defaultValue={editing.note || ""} /></label>
      <button className="primary" disabled={busy !== ""} type="submit">{busy === `${editing.id}:edit` ? "جاري الحفظ..." : "حفظ التعديلات"}</button>
    </form>}
    {visible.length === 0 ? <div className="dashboard-empty"><Package aria-hidden="true" /><h3>لا توجد منتجات مطابقة</h3><p>أضيفي منتجاً من نموذج المنتجات، أو عدّلي كلمة البحث.</p></div> : <div className="admin-product-list">{visible.map((product) => {
      const meters = stock(product);
      return <article className="admin-product-row" key={product.id}>
        <div className="admin-product-thumb">{product.image_url ? <img src={product.image_url} alt={product.name_ar} /> : <Package aria-hidden="true" />}</div>
        <div className="admin-product-info"><strong>{product.name_ar}</strong><small>{product.name_en || product.fabric_type} · {product.slug}</small><span>{Number(product.price_egp).toLocaleString("ar-EG")} ج.م / متر · {meters.toLocaleString("ar-EG")} متر</span>{Boolean(product.color_variants?.length) && <div className="admin-color-stock-list">{product.color_variants?.map((variant) => <label key={variant.name_ar}>{variant.name_ar}<input type="number" min="0" step="0.5" defaultValue={variant.meters} aria-label={`مخزون ${variant.name_ar}`} onBlur={(event) => { const next = Number(event.currentTarget.value); if (Number.isFinite(next) && next !== Number(variant.meters)) void update(product, "color-stock", next, variant.name_ar); }} /></label>)}</div>}<div className="admin-product-badges"><small className={product.active ? "status-good" : "status-muted"}>{product.active ? "منشور" : "موقوف"}</small><small className={product.verified ? "status-good" : "status-muted"}>{product.verified ? "موثق" : "بانتظار التحقق"}</small></div></div>
        <div className="admin-product-actions"><label>المخزون<input type="number" min="0" step="0.5" defaultValue={meters} onBlur={(event) => { const next = Number(event.currentTarget.value); if (Number.isFinite(next) && next !== meters) void update(product, "stock", next); }} /></label><button type="button" title="تعديل المنتج" aria-label={`تعديل ${product.name_ar}`} disabled={busy !== ""} onClick={() => setEditing(product)}><Pencil aria-hidden="true" /></button><button type="button" title={product.active ? "إيقاف النشر" : "نشر المنتج"} disabled={busy !== ""} onClick={() => void update(product, product.active ? "unpublish" : "publish")}>{product.active ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}</button>{product.verified ? <button type="button" title="إلغاء التوثيق" disabled={busy !== ""} onClick={() => void update(product, "unverify")}><X aria-hidden="true" /></button> : <button type="button" title="توثيق المنتج" disabled={busy !== ""} onClick={() => void update(product, "verify")}><Check aria-hidden="true" /></button>}<button type="button" title="إيقاف المنتج" aria-label={`إيقاف ${product.name_ar}`} disabled={busy !== "" || !product.active} onClick={() => void archive(product)}><Trash2 aria-hidden="true" /></button></div>
      </article>;
    })}</div>}
  </section>;
}
