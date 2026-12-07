"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./Icon";
import { BrandWordmark } from "./BrandMark";
import { logout } from "@/app/actions/auth";
import { ROLE_LABEL, type Role } from "@/lib/roles";
import { initials } from "@/lib/format";

type Item =
  | { section: string; adminOnly?: boolean; perm?: string }
  | { href: string; icon: string; label: string; badgeKey?: "students" | "leads"; adminOnly?: boolean; perm?: string };

// Разделы сгруппированы по задачам дня: кто учится → как идут занятия → деньги.
// Раньше «Учебный процесс» вмещал 10 пунктов вперемешку, а «Учителя» и «преподаватели» путались.
const NAV_FULL: Item[] = [
  { href: "/dashboard", icon: "dashboard", label: "Главная" },
  { section: "Ученики" },
  { href: "/students", icon: "students", label: "Ученики", badgeKey: "students" },
  { href: "/groups", icon: "groups", label: "Группы" },
  { href: "/leads", icon: "leads", label: "Лиды", badgeKey: "leads", perm: "leads" },
  { section: "Занятия" },
  { href: "/schedule", icon: "schedule", label: "Расписание" },
  { href: "/journal", icon: "check", label: "Журнал" },
  { href: "/unfilled", icon: "bell", label: "Не заполнено" },
  { href: "/makeups", icon: "clock", label: "Отработки" },
  { href: "/teachers", icon: "teachers", label: "Преподаватели", perm: "teachers" },
  { section: "Учёба" },
  { href: "/grades", icon: "chart", label: "Успеваемость" },
  { href: "/tests", icon: "edit", label: "Тесты" },
  { href: "/homework", icon: "book", label: "Домашние задания" },
  { href: "/materials", icon: "export", label: "Материалы" },
  { href: "/zachets", icon: "check", label: "Зачёты" },
  { href: "/career-test", icon: "pin", label: "Профориентация" },
  { section: "Деньги" },
  { href: "/payments", icon: "payments", label: "Оплаты", perm: "finance" },
  { href: "/reminders", icon: "bell", label: "Напоминания", perm: "finance" },
  { href: "/expenses", icon: "money", label: "Расходы", perm: "finance" },
  { href: "/payroll", icon: "money", label: "Зарплата", perm: "payroll" },
  { href: "/subjects", icon: "book", label: "Предметы и цены" },
  { href: "/reports", icon: "chart", label: "Отчёты", perm: "reports" },
  { section: "Система", adminOnly: true },
  { href: "/users", icon: "students", label: "Пользователи", adminOnly: true },
  { href: "/settings", icon: "pin", label: "Настройки", adminOnly: true },
  { href: "/audit", icon: "clock", label: "История", adminOnly: true },
  { href: "/stats", icon: "chart", label: "Статистика", adminOnly: true },
];

// Для преподавателя — только его разделы: сначала занятия, с которыми он работает каждый день
const NAV_TEACHER: Item[] = [
  { href: "/dashboard", icon: "dashboard", label: "Главная" },
  { section: "Занятия" },
  { href: "/schedule", icon: "schedule", label: "Расписание" },
  { href: "/journal", icon: "check", label: "Журнал" },
  { href: "/unfilled", icon: "bell", label: "Не заполнено" },
  { href: "/makeups", icon: "clock", label: "Отработки" },
  { section: "Ученики" },
  { href: "/my-students", icon: "students", label: "Мои ученики" },
  { href: "/groups", icon: "groups", label: "Мои группы" },
  { section: "Учёба" },
  { href: "/grades", icon: "chart", label: "Успеваемость" },
  { href: "/tests", icon: "edit", label: "Тесты" },
  { href: "/homework", icon: "book", label: "Домашние задания" },
  { href: "/materials", icon: "export", label: "Материалы" },
  { section: "Деньги" },
  { href: "/my-salary", icon: "money", label: "Моя зарплата" },
];

// Куратор: свои группы, их расписание и журнал. Из денег видит только свою зарплату.
const NAV_CURATOR: Item[] = [
  { href: "/dashboard", icon: "dashboard", label: "Главная" },
  { section: "Занятия" },
  { href: "/schedule", icon: "schedule", label: "Расписание" },
  { href: "/journal", icon: "check", label: "Журнал" },
  { href: "/unfilled", icon: "bell", label: "Не заполнено" },
  { section: "Ученики" },
  { href: "/my-students", icon: "students", label: "Мои ученики" },
  { href: "/groups", icon: "groups", label: "Мои группы" },
  { section: "Учёба" },
  { href: "/grades", icon: "chart", label: "Успеваемость" },
  { href: "/homework", icon: "book", label: "Домашние задания" },
  { href: "/materials", icon: "export", label: "Материалы" },
  { href: "/zachets", icon: "check", label: "Зачёты" },
  { section: "Деньги" },
  { href: "/my-salary", icon: "money", label: "Моя зарплата" },
];

export function Sidebar({
  user,
  counts,
  denied = [],
}: {
  user: { name?: string | null; role?: string };
  counts: { students: number; leads: number };
  denied?: string[];
}) {
  const pathname = usePathname();
  const nav = (user.role === "TEACHER" ? NAV_TEACHER : user.role === "CURATOR" ? NAV_CURATOR : NAV_FULL).filter(
    (i) =>
      (!("adminOnly" in i && i.adminOnly) || user.role === "ADMIN") &&
      // скрыть модули, запрещённые менеджеру
      !(i.perm && user.role === "MANAGER" && denied.includes(i.perm))
  );
  // убрать заголовки секций, оставшиеся без пунктов
  const visible = nav.filter((item, i) => {
    if (!("section" in item)) return true;
    const next = nav[i + 1];
    return next != null && !("section" in next);
  });
  const closeNav = () => document.documentElement.classList.remove("nav-open");

  return (
    <>
    <div className="nav-scrim" onClick={closeNav} />
    <aside className="sidebar">
      <div className="brand brand-logo">
        <BrandWordmark light width={164} />
        <span>Офлайн-школа · CRM</span>
      </div>

      <div className="nav-scroll">
        {visible.map((item, i) =>
          "section" in item ? (
            <div className="nav-label" key={"s" + i}>
              {item.section}
            </div>
          ) : (
            <Link
              key={item.href}
              href={item.href}
              onClick={closeNav}
              className={`nav-item ${pathname.startsWith(item.href) ? "active" : ""}`}
            >
              <Icon name={item.icon} />
              {item.label}
              {item.badgeKey && counts[item.badgeKey] > 0 && <span className={item.badgeKey === "students" ? "badge neutral" : "badge"}>{counts[item.badgeKey]}</span>}
            </Link>
          )
        )}
      </div>

      <div className="side-foot">
        <div className="av">{initials(user.name ?? "?")}</div>
        <div>
          <div className="nm">{user.name}</div>
          <div className="rl">{ROLE_LABEL[(user.role as Role) ?? "MANAGER"] ?? "Пользователь"}</div>
        </div>
        <form action={logout}>
          <button className="logout" title="Выйти" type="submit">
            <Icon name="logout" size={16} />
          </button>
        </form>
      </div>
    </aside>
    </>
  );
}
