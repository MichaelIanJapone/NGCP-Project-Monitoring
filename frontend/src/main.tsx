import "@fontsource-variable/inter";
import "./styles.css";
import "./dark-theme.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { BrowserRouter } from "react-router-dom";
import { App, sessionKey } from "./app";
import { ApiError } from "./lib/api";
import { refreshWorkloadQueries } from "./engineer-workload";

const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchInterval: (query) =>
        refreshWorkloadQueries(query) ? 30_000 : false,
      retry: (attempt, error) =>
        !(error instanceof ApiError && error.status < 500) && attempt < 1,
    },
  },
  queryCache: new QueryCache({
    onError(error, query) {
      if (
        error instanceof ApiError &&
        error.status === 401 &&
        query.queryKey[0] !== sessionKey[0]
      ) {
        void client.cancelQueries({
          predicate: (entry) => entry.queryKey[0] !== sessionKey[0],
        });
        client.setQueryData(sessionKey, null);
        client.removeQueries({
          predicate: (entry) => entry.queryKey[0] !== sessionKey[0],
        });
      }
    },
  }),
});
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
