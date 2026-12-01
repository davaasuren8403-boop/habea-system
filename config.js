// Supabase төслийн тохиргоо.
// Supabase → Project Settings → API хэсгээс хуулж тавина.
// anon (publishable) түлхүүр нийтэд харагдаж болно: хамгаалалт нь RLS дээр суурилдаг.
// service_role түлхүүрийг ХЭЗЭЭ Ч энд бүү тавь.
window.APP_CONFIG = {
  SUPABASE_URL: "https://YOUR-PROJECT.supabase.co",
  SUPABASE_ANON_KEY: "YOUR-ANON-PUBLIC-KEY"
};
