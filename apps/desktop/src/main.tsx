import { Toaster } from "@hype/ui/components/sonner";
import { TooltipProvider } from "@hype/ui/components/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app";
import { ErrorBoundary, reportClientError } from "./components/error-boundary";
import { initTheme, useTheme } from "./lib/theme";
import "./index.css";

const queryClient = new QueryClient({
	defaultOptions: {
		queries: { refetchOnWindowFocus: false, retry: 1, staleTime: 15_000 },
	},
});

function ThemedToaster() {
	const { resolvedTheme } = useTheme();
	return <Toaster position="bottom-right" theme={resolvedTheme} />;
}

initTheme();
// Errors outside React rendering (event handlers, async work).
window.addEventListener("error", (event) => reportClientError(event.error));
window.addEventListener("unhandledrejection", (event) =>
	reportClientError(event.reason)
);
const root = document.querySelector("#root");
if (root) {
	createRoot(root).render(
		<StrictMode>
			<ErrorBoundary>
				<QueryClientProvider client={queryClient}>
					<TooltipProvider>
						<App />
						<ThemedToaster />
					</TooltipProvider>
				</QueryClientProvider>
			</ErrorBoundary>
		</StrictMode>
	);
}
