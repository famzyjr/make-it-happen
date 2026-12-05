
import React from "react";
import ReactDOM from "react-dom/client";

import App from "./App";
import "./index.css";

import { AuthProvider } from "./context/AuthProvider";
import { TaskProvider } from "./context/TaskProvider";
import { ScheduleProvider } from "./context/ScheduleProvider";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <AuthProvider>
      <TaskProvider>
        <ScheduleProvider>
          <App />
        </ScheduleProvider>
      </TaskProvider>
    </AuthProvider>
  </React.StrictMode>
);
