import { createRoot } from "react-dom/client";
import { ServerApp } from "./components/ServerApp.tsx";
import "./index.css";
import { UIProvider } from "./store/ui.tsx";

const container = document.getElementById("root");
if (!container) throw new Error("Root container not found");

createRoot(container).render(
    <UIProvider>
      <ServerApp />
    </UIProvider>
  ,
);
