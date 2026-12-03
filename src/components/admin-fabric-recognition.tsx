"use client";

import { ChangeEvent, useState } from "react";
import { ScanSearch, Upload, CheckCircle2, AlertCircle, ImagePlus } from "lucide-react";
import { supabase } from "@/lib/supabase";

type Color = { name_ar: string; name_en: string; source_image_indices: number[]; meters: string };
type Garment = { name_ar: string; name_en: string; description_ar: string };
type Fabric = { name_ar: string; name_en: string; category: string; description_ar: string; texture_observation: string; confidence: "low" | "medium" | "high"; review_note: string; source_image_indices: number[]; colors: Color[]; suitable_garments: Garment[]; price: string; meters: string };
const uniqueSuffix = () => Date.now().toString(36);

async function optimizeImage(file: File) {
  const source = await createImageBitmap(file);
  const scale = Math.min(1, 1500 / Math.max(source.width, source.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(source.width * scale);
  canvas.height = Math.round(source.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("تعذر تجهيز الصورة");
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  source.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
  if (!blob) throw new Error("تعذر ضغط الصورة");
  return new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "fabric"}.jpg`, { type: "image/jpeg" });
}

export default function AdminFabricRecognition() {
  const [files, setFiles] = useState<File[]>([]);
  const [storedImageUrls, setStoredImageUrls] = useState<string[]>([]);
  const [fabrics, setFabrics] = useState<Fabric[]>([]);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const chooseFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files || []);
    setError(""); setMessage(""); setFabrics([]); setStoredImageUrls([]);
    if (selected.length > 16) { setFiles([]); setError("اختاري 16 صورة بحد أقصى في الدفعة الواحدة."); return; }
    if (selected.some((file) => file.size > 20 * 1024 * 1024)) { setFiles([]); setError("حجم كل صورة يجب ألا يتجاوز 20MB قبل ضغطها."); return; }
    if (selected.some((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type))) { setFiles([]); setError("الصيغ المدعومة: JPG وPNG وWebP."); return; }
    setFiles(selected);
  };

  const analyze = async () => {
    if (!files.length) return;
    setBusy("analyze"); setMessage(""); setError("");
    try {
      const storage = supabase;
      if (!storage) throw new Error("إعداد تخزين الصور غير متاح في هذا المتصفح.");
      const { data: { user } } = await storage.auth.getUser();
      if (!user) throw new Error("انتهت الجلسة؛ سجّلي الدخول مرة أخرى.");
      const imageUrls = await Promise.all(files.map(async (file, index) => {
        const optimized = await optimizeImage(file);
        const path = `${user.id}/fabric-catalog/${uniqueSuffix()}-${crypto.randomUUID()}-${index}.jpg`;
        const { error: uploadError } = await storage.storage.from("product-images").upload(path, optimized, { contentType: "image/jpeg", upsert: false });
        if (uploadError) throw new Error("تعذر رفع صور الدفعة إلى مخزن الكتالوج.");
        return storage.storage.from("product-images").getPublicUrl(path).data.publicUrl;
      }));
      setStoredImageUrls(imageUrls);
      const response = await fetch("/api/admin/fabric-recognition", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ images: imageUrls }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(response.status === 501 ? "خدمة تحليل الصور غير مفعّلة على الخادم حالياً. أضيفي OPENAI_API_KEY إلى بيئة التشغيل لتفعيلها." : payload.error || "تعذر تحليل الصور.");
      setFabrics((payload.fabrics as Omit<Fabric, "price" | "meters">[]).map((fabric) => ({ ...fabric, colors: fabric.colors.map((color) => ({ ...color, meters: "0" })), price: "600", meters: "0" })));
      setMessage(`تم تحليل ${files.length} صور معاً وتجميعها في ${payload.fabrics.length} أنواع مقترحة. راجعي كل مسودة قبل الحفظ.`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "تعذر تحليل الصور."); }
    finally { setBusy(""); }
  };

  const changeFabric = (index: number, field: keyof Fabric, value: string) => setFabrics((items) => items.map((item, current) => current === index ? { ...item, [field]: value } : item));
  const changeColorStock = (fabricIndex: number, colorIndex: number, meters: string) => setFabrics((items) => items.map((item, current) => current === fabricIndex ? { ...item, colors: item.colors.map((color, currentColor) => currentColor === colorIndex ? { ...color, meters } : color) } : item));

  const saveDraft = async (fabric: Fabric, index: number) => {
    const storage = supabase;
    if (!storage) return setError("إعداد تخزين الصور غير متاح في هذا المتصفح.");
    if (!fabric.name_ar.trim() || Number(fabric.price) < 600 || Number(fabric.price) > 750 || Number(fabric.meters) < 0 || fabric.colors.some((color) => !Number.isFinite(Number(color.meters)) || Number(color.meters) < 0)) return setError("راجعي الاسم والسعر (600–750 ج.م) ومخزون الألوان قبل الحفظ.");
    setBusy(`save-${index}`); setError(""); setMessage("");
    try {
      const { data: { user } } = await storage.auth.getUser();
      if (!user) throw new Error("انتهت الجلسة؛ سجّلي الدخول مرة أخرى.");
      const uploaded = await Promise.all(fabric.source_image_indices.map((oneBasedIndex) => {
        const imageUrl = storedImageUrls[oneBasedIndex - 1];
        if (!imageUrl) throw new Error("إحدى الصور المرجعية غير متاحة في مخزن الصور.");
        return imageUrl;
      }));
      const baseSlug = (fabric.name_en.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "fabric").slice(0, 48);
      const slug = `${baseSlug}-${uniqueSuffix()}-${index + 1}`;
      const totalMeters = fabric.colors.length ? fabric.colors.reduce((sum, color) => sum + Number(color.meters), 0) : Number(fabric.meters);
      const colorVariants = fabric.colors.map((color) => ({ name_ar: color.name_ar, name_en: color.name_en, meters: Number(color.meters), image_url: color.source_image_indices.map((sourceIndex) => uploaded[fabric.source_image_indices.indexOf(sourceIndex)]).find(Boolean) || null }));
      const response = await fetch("/api/merchant/products", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ nameAr: fabric.name_ar, nameEn: fabric.name_en, slug, fabricType: fabric.category, priceEgp: Number(fabric.price), meters: totalMeters, colors: fabric.colors.map((color) => color.name_ar), colorVariants, imageUrl: uploaded[0], galleryUrls: uploaded, note: `${fabric.description_ar}\n\nملاحظة الملمس المرئي: ${fabric.texture_observation}`, feel: fabric.texture_observation, garmentInspirations: fabric.suitable_garments, aiReview: { confidence: fabric.confidence, reviewNote: fabric.review_note, sourcePhotoCount: uploaded.length }, draftOnly: true }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "تعذر حفظ مسودة القماش.");
      setFabrics((items) => items.filter((_, current) => current !== index));
      setMessage(`تم حفظ «${fabric.name_ar}» كمسودة غير منشورة، بإجمالي مخزون ${totalMeters} متر. راجعي الاسم والسعر والألوان قبل التوثيق.`);
      if (!fabrics.length || fabrics.length === 1) setFiles([]);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "تعذر حفظ المسودة."); }
    finally { setBusy(""); }
  };

  return <section className="dashboard-panel fabric-recognition">
    <div className="panel-head"><div><p className="eyebrow">كتالوج الأقمشة / مراجعة ذكية</p><h2>حلّلي صور الأقمشة دفعة واحدة</h2></div><ScanSearch aria-hidden="true" /></div>
    <p>ارفعي الصور الأصلية كلها لتحليل الأنواع والألوان معاً، ثم احفظي كل نوع كمسودة مستقلة. الصور المنشورة تظل مخزوناً فعلياً؛ حددي المخزون يدوياً ولا تنشري قبل مراجعة المسؤول.</p>
    <label className="fabric-recognition-upload"><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={chooseFiles} /><ImagePlus aria-hidden="true" /><strong>{files.length ? `${files.length} صور مختارة` : "اختاري صور الأقمشة"}</strong><small>حتى 16 صورة في الدفعة، والصور تُضغط قبل التحليل والرفع</small><Upload aria-hidden="true" /></label>
    <div className="fabric-recognition-actions"><button type="button" className="primary" disabled={!files.length || !!busy} onClick={() => void analyze()}>{busy === "analyze" ? "جاري تحليل كل الصور..." : "حلّلي الصور معاً"}</button><small>يحتاج مفتاح OpenAI مفعّلاً على الخادم.</small></div>
    {message && <p className="fabric-recognition-message"><CheckCircle2 aria-hidden="true" />{message}</p>}{error && <p className="fabric-recognition-error"><AlertCircle aria-hidden="true" />{error}</p>}
    {fabrics.map((fabric, index) => <article className="fabric-analysis-card" key={`${fabric.name_en}-${index}`}>
      <div className="fabric-analysis-head"><div><small>مجموعة {index + 1} · ثقة التحليل: {fabric.confidence === "high" ? "مرتفعة" : fabric.confidence === "medium" ? "متوسطة" : "منخفضة"}</small><h3>{fabric.name_ar}</h3></div><button type="button" className="primary" disabled={!!busy} onClick={() => void saveDraft(fabric, index)}>{busy === `save-${index}` ? "جاري حفظ المسودة..." : "حفظ كمسودة"}</button></div>
      <div className="fabric-analysis-fields"><label>الاسم العربي<input value={fabric.name_ar} onChange={(event) => changeFabric(index, "name_ar", event.target.value)} /></label><label>English name<input dir="ltr" value={fabric.name_en} onChange={(event) => changeFabric(index, "name_en", event.target.value)} /></label><label>القسم المقترح<input value={fabric.category} onChange={(event) => changeFabric(index, "category", event.target.value)} /></label><label>السعر المقترح / متر<input type="number" min="600" max="750" step="50" value={fabric.price} onChange={(event) => changeFabric(index, "price", event.target.value)} /></label>{!fabric.colors.length && <label>المخزون الفعلي بالمتر<input type="number" min="0" step="0.5" value={fabric.meters} onChange={(event) => changeFabric(index, "meters", event.target.value)} /><small>يبدأ بصفر؛ أدخلي الكمية التي تأكدتِ منها فقط.</small></label>}</div>
      <p>{fabric.description_ar} {fabric.texture_observation}</p><p className="fabric-analysis-review">مراجعة مطلوبة: {fabric.review_note} · الصور المرتبطة: {fabric.source_image_indices.join("، ")}</p>
      <div className="fabric-analysis-colors"><strong>الألوان ومخزون كل لون:</strong>{fabric.colors.length ? <div className="fabric-color-edit-list">{fabric.colors.map((color, colorIndex) => <label key={`${color.name_ar}-${colorIndex}`}><span>{color.name_ar} <small dir="ltr">{color.name_en}</small></span><input type="number" min="0" step="0.5" value={color.meters} aria-label={`مخزون ${color.name_ar} بالمتر`} onChange={(event) => changeColorStock(index, colorIndex, event.target.value)} /></label>)}</div> : <span> لم تظهر ألوان مؤكدة؛ راجعي الصور قبل الإضافة.</span>}</div>
      <div className="fabric-analysis-garments"><strong>اقتراحات الخياطة:</strong> {fabric.suitable_garments.map((garment) => `${garment.name_ar} (${garment.name_en})`).join("، ") || "لا توجد اقتراحات مؤكدة"}</div>
    </article>)}
  </section>;
}
