import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Gestor de Escala 5x2 CLT | GRUPO SBF',
  description: 'Sistema inteligente de gestão de escalas no regime 5x2 com motor de conformidade trabalhista CLT, 2 folgas semanais, rotação de domingos e auditoria em tempo real para o Grupo SBF.',
  icons: {
    icon: '/logo-sbf.jpg'
  }
};

export default function RootLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR" className="dark">
      <body className="min-h-screen antialiased bg-[#050608] text-[#F5F7FA] font-sans selection:bg-[#E31B23] selection:text-white relative overflow-x-hidden">
        {/* Subtle Top Accent Hairline */}
        <div className="fixed top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[#E31B23] to-transparent opacity-60 z-50 pointer-events-none" />

        {/* Minimal Corporate Ambient Lighting */}
        <div className="fixed top-[-150px] right-[-100px] w-[500px] h-[300px] rounded-full bg-[#E31B23]/5 blur-[140px] pointer-events-none -z-10" />

        {/* WATERMARK TEMPORÁRIA — ZEPHYRA (remover quando solicitado) */}
        <div
          aria-hidden="true"
          className="fixed inset-0 z-30 pointer-events-none select-none flex items-center justify-center overflow-hidden no-print"
        >
          <img
            src="/watermark-zephyra.jpg"
            alt=""
            className="w-[340px] h-[340px] sm:w-[480px] sm:h-[480px] object-contain rounded-full opacity-[0.09] mix-blend-screen"
            style={{
              maskImage: 'radial-gradient(circle, black 58%, transparent 74%)',
              WebkitMaskImage: 'radial-gradient(circle, black 58%, transparent 74%)'
            }}
          />
        </div>
        <div
          aria-hidden="true"
          className="fixed top-3 right-4 z-40 pointer-events-none select-none flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-[#0D1117]/85 backdrop-blur-md border border-[#D4AF37]/40 shadow-lg opacity-90 no-print"
        >
          <img
            src="/watermark-zephyra.jpg"
            alt="Zephyra"
            className="w-8 h-8 rounded-full object-cover border border-[#D4AF37]/60"
          />
          <div className="leading-tight pr-1">
            <div className="text-[10px] font-bold tracking-widest text-[#F5D061] uppercase">
              ZEPHYRA
            </div>
            <div className="text-[9px] font-mono text-[#D1D5DB]/85">
              YURE 103559
            </div>
          </div>
        </div>
        <div aria-hidden="true" className="print-watermark-layer">
          <img src="/watermark-zephyra.jpg" alt="" />
        </div>
        {/* FIM WATERMARK TEMPORÁRIA */}

        {children}
      </body>
    </html>
  );
}
