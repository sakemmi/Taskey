import type { ReactNode } from 'react';
import { Eye, KeyRound, PenLine, ShieldCheck } from 'lucide-react';
import { Logo } from './Logo';
import { ThemeToggle } from './ThemeToggle';

const features = [
  {
    icon: PenLine,
    title: 'Parent Key — редактирование',
    text: 'Создавайте, меняйте и завершайте задачи в общем списке.',
  },
  {
    icon: Eye,
    title: 'Share Key — только просмотр',
    text: 'Получатель видит задачи и сроки, но не может ничего изменить.',
  },
  {
    icon: KeyRound,
    title: 'Один ключ — один список',
    text: 'Остальные ваши списки и аккаунт остаются закрытыми.',
  },
];

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper lg:grid lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
      <aside className="on-dark relative hidden overflow-hidden bg-brand px-10 py-11 text-white lg:flex lg:flex-col lg:justify-between xl:px-16 xl:py-12">
        <div className="auth-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div
          className="pointer-events-none absolute -left-40 top-1/4 h-[420px] w-[420px] rounded-full bg-lime/[0.09] blur-3xl"
          aria-hidden="true"
        />
        <svg
          viewBox="0 0 420 420"
          className="pointer-events-none absolute -bottom-24 -right-24 h-[430px] w-[430px] text-lime/[0.12]"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="126" cy="126" r="70" stroke="currentColor" strokeWidth="20" />
          <path
            d="M178 178 L352 352 M284 286 L320 250 M326 328 L362 292 M368 370 L404 334"
            stroke="currentColor"
            strokeWidth="20"
            strokeLinecap="round"
          />
        </svg>

        <div className="relative z-10">
          <Logo variant="light" />
        </div>

        <div className="relative z-10 my-12 max-w-[500px]">
          <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-lime/90">
            Задачи под ключом
          </p>
          <h1 className="mt-5 text-[42px] font-extrabold leading-[1.06] tracking-[-0.04em] xl:text-[52px]">
            Один список.
            <br />
            <span className="text-lime">Два ключа.</span>
            <br />
            Полный контроль.
          </h1>
          <p className="mt-6 max-w-[430px] text-[15px] leading-relaxed text-white/70">
            Делитесь задачами, не открывая доступ ко всему аккаунту. Каждый ключ действует только
            на один список и проверяется сервером при каждом действии.
          </p>

          <ul className="mt-9 space-y-5">
            {features.map((feature) => {
              const Icon = feature.icon;
              return (
                <li key={feature.title} className="flex items-start gap-3.5">
                  <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.06] text-lime">
                    <Icon size={18} strokeWidth={2.1} aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-white">{feature.title}</p>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-white/55">{feature.text}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="relative z-10 flex items-center gap-2 text-xs text-white/45">
          <ShieldCheck size={15} aria-hidden="true" />
          Пароли — scrypt, ключи — HMAC и AES-256-GCM
        </div>
      </aside>

      <main className="flex min-h-dvh flex-col px-5 py-7 sm:px-8 lg:px-12 lg:py-9 xl:px-20">
        <div className="flex items-center justify-between gap-3">
          <div className="lg:hidden">
            <Logo />
          </div>
          <ThemeToggle className="ml-auto" />
        </div>
        <div className="flex flex-1 items-center justify-center py-9 sm:py-12">
          <div className="w-full max-w-[430px]">{children}</div>
        </div>
        <p className="text-center text-xs text-ink-faint lg:text-left">
          © {new Date().getFullYear()} Taskey. Спокойное управление задачами.
        </p>
      </main>
    </div>
  );
}
