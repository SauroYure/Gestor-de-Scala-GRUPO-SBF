import type { Metadata } from 'next';
import './globals.css';
import FirebaseAnalyticsInit from '@/components/FirebaseAnalyticsInit';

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

        <FirebaseAnalyticsInit />
        {children}
      </body>
    </html>
  );
}
