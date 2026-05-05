import { HeadContent, Scripts, createRootRoute } from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { TanStackDevtools } from "@tanstack/react-devtools";
import { Sidebar } from "#/components/layout/Sidebar";
import { Toaster } from "#/components/ui/sonner";
import appCss from "../styles.css?url";
import { ThemeProvider } from "#/utils/theme-provider";
import { atlasWS } from "#/utils/websocket";
import { useAppStore } from "#/store";
import { useEffect } from "react";

const THEME_INIT_SCRIPT = `(function(){try{var stored=window.localStorage.getItem('theme');var mode=(stored==='light'||stored==='dark'||stored==='auto')?stored:'auto';var prefersDark=window.matchMedia('(prefers-color-scheme: dark)').matches;var resolved=mode==='auto'?(prefersDark?'dark':'light'):mode;var root=document.documentElement;root.classList.remove('light','dark');root.classList.add(resolved);if(mode==='auto'){root.removeAttribute('data-theme')}else{root.setAttribute('data-theme',mode)}root.style.colorScheme=resolved;}catch(e){}})();`;

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "ATLAS — SOC Platform" },
    ],
    links: [{ rel: "stylesheet", href: appCss }],
  }),
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: React.ReactNode }) {
  const handleWsMessage = useAppStore((s) => s.handleWsMessage);
  const setWsOnline = useAppStore((s) => s.setWsOnline);

  useEffect(() => {
    atlasWS.connect();
    const unsubMsg = atlasWS.on(handleWsMessage);
    const unsubStatus = atlasWS.onStatus(setWsOnline);
    return () => {
      unsubMsg();
      unsubStatus();
    };
  }, [handleWsMessage, setWsOnline]);

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-background text-foreground antialiased">
        <ThemeProvider>
          <div className="flex min-h-dvh">
            <Sidebar />
            <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
              <main className="flex-1 overflow-auto relative pt-16">
                {children}
              </main>
            </div>
          </div>
          <Toaster position="bottom-right" />
          <TanStackDevtools
            config={{ position: "bottom-right" }}
            plugins={[
              {
                name: "Tanstack Router",
                render: <TanStackRouterDevtoolsPanel />,
              },
            ]}
          />
        </ThemeProvider>
        <Scripts />
      </body>
    </html>
  );
}
