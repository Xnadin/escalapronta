/* =====================================================================
   EscalaPronta — configuração
   Enquanto SUPABASE_URL estiver vazio, o app roda em MODO DEMONSTRAÇÃO:
   login e pagamento são simulados e os dados ficam só neste navegador.
   Quando criar o projeto no Supabase, cole aqui a URL e a chave "anon"
   (Supabase > Project Settings > API). O passo a passo está no
   arquivo COMO-COLOCAR-NO-AR.md
   ===================================================================== */
const CONFIG = {
  SUPABASE_URL: 'https://amgjkzvncdddkvtenlbm.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_wnCi773m323SKd3v_s60tA_T8APd7gS',  // chave pública (pode ficar no site)
  PRECO_PRO: 24.90,          // só para mostrar na tela; o preço cobrado de verdade fica no servidor
  DIAS_PRO: 30,
  WHATSAPP_SUPORTE: ''       // opcional, ex.: '5531999999999'
};
