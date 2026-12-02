import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "bootstrap/dist/css/bootstrap-grid.min.css";
import "bootstrap/dist/css/bootstrap-utilities.min.css";
import "@/styles/globals.css";
import App from "./App";
import "@/styles/refinement.css";
import "@/styles/aerosense-color.css";
import "@/styles/site-polish.css";
import "@/styles/material.css";
import "@/styles/ui-system.css";


createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
