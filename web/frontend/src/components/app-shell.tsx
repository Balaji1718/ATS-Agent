import { type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { useSession, useSignOut } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { initials } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Toaster } from "@/components/ui/sonner";
import {
  BrainCircuit,
  FileText,
  FolderOpen,
  History,
  LayoutDashboard,
  LaptopMinimal,
  LogOut,
  Moon,
  Settings,
  Sun,
  UserRound,
  Wand2,
} from "lucide-react";

const nav = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/workspace", label: "Workspace", icon: Wand2 },
  { to: "/history", label: "History", icon: History },
  { to: "/resumes", label: "Resumes", icon: FolderOpen },
  { to: "/evidence", label: "Evidence", icon: FileText },
] as const;

const settingsNav = [
  { to: "/settings/providers", label: "AI providers", icon: BrainCircuit },
  { to: "/settings/account", label: "Account", icon: UserRound },
  { to: "/settings/preferences", label: "Preferences", icon: Settings },
] as const;

function NavItem({ to, label, icon: Icon }: { to: string; label: string; icon: typeof LayoutDashboard }) {
  return (
    <Link
      to={to as any}
      className="flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
      activeProps={{
        className: "bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
      }}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      {label}
    </Link>
  );
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`Switch to ${next} theme`}
      onClick={() => setTheme(next)}
      className="text-muted-foreground"
    >
      {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  );
}

function UserMenu() {
  const session = useSession();
  const signOut = useSignOut();
  const navigate = useNavigate();
  const email = session.user?.email ?? "";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 w-9 rounded-full p-0" aria-label="Account menu">
          <Avatar className="size-9">
            <AvatarFallback className="bg-primary text-primary-foreground text-xs font-semibold">
              {initials(email || "U")}
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="truncate font-normal">
          <span className="block truncate text-sm font-medium text-foreground">{email}</span>
          <span className="text-xs text-muted-foreground">Signed in</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => navigate({ to: "/settings/account" })}>
          <UserRound className="size-4" /> Account
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => navigate({ to: "/settings/preferences" })}>
          <Settings className="size-4" /> Preferences
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={async () => {
            await signOut();
            navigate({ to: "/auth" as any });
          }}
        >
          <LogOut className="size-4" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2.5" aria-label="ATS Resume Studio home">
      <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <LaptopMinimal className="size-4.5" aria-hidden />
      </span>
      {!compact && (
        <span className="flex flex-col">
          <span className="text-sm font-semibold tracking-tight text-foreground">ATS Resume Studio</span>
          <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            Deterministic Engine
          </span>
        </span>
      )}
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground antialiased selection:bg-primary/20 selection:text-primary">
      <div className="flex min-h-screen flex-1">
        {/* Desktop Sidebar */}
        <aside
          aria-label="Sidebar navigation"
          className="hidden w-64 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground lg:flex"
        >
          <div className="flex h-16 items-center px-5">
            <BrandMark />
          </div>

          <div className="flex flex-1 flex-col justify-between px-3 py-4">
            <nav aria-label="Main" className="space-y-1">
              <div className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">
                Workspace
              </div>
              {nav.map((item) => (
                <NavItem key={item.to} {...item} />
              ))}
            </nav>

            <nav aria-label="Settings" className="space-y-1 pt-6 border-t border-sidebar-border">
              <div className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">
                Configuration
              </div>
              {settingsNav.map((item) => (
                <NavItem key={item.to} {...item} />
              ))}
            </nav>
          </div>

          <div className="border-t border-sidebar-border p-3 text-xs text-sidebar-foreground/60">
            <div className="flex items-center justify-between px-2 py-1">
              <span className="font-mono text-[11px]">v2.0 engine</span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-success">
                <span className="size-1.5 rounded-full bg-success" />
                online
              </span>
            </div>
          </div>
        </aside>

        {/* Main Content Area */}
        <div className="flex flex-1 flex-col min-w-0">
          {/* Top header on mobile / small screens */}
          <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur-md">
            <div className="flex h-14 items-center justify-between px-4 lg:px-6">
              <div className="flex items-center gap-3">
                <div className="lg:hidden">
                  <BrandMark compact />
                </div>
              </div>

              {/* Desktop quick nav pills */}
              <nav aria-label="Primary" className="hidden min-w-0 items-center gap-1 lg:flex lg:pl-1">
                {nav.slice(0, 2).map((item) => (
                  <NavItem key={item.to} {...item} />
                ))}
              </nav>
              <div className="flex items-center gap-1.5">
                <ThemeToggle />
                <UserMenu />
              </div>
            </div>
            {/* Mobile nav row */}
            <nav aria-label="Primary mobile" className="flex items-center gap-1 overflow-x-auto border-t px-3 py-1.5 lg:hidden">
              {[...nav, ...settingsNav].map((item) => (
                <Link
                  key={item.to}
                  to={item.to as any}
                  className="whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground"
                  activeProps={{
                    className: "bg-accent text-accent-foreground",
                  }}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </header>

          <main id="main-content" key={location.pathname} className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 lg:px-8">
            {children}
          </main>
        </div>
      </div>
      <Toaster richColors position="bottom-right" />
    </div>
  );
}
