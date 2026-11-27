
import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import LandingPage from "./pages/LandingPage";
import AuthPage from "./pages/AuthPage";
import Dashboard from "./pages/Dashboard";

function App() {
  const [theme, setTheme] = useState(
    () => localStorage.getItem("mih-theme") || "light"
  );

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("mih-theme", theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((current) => (current === "light" ? "dark" : "light"));
  };

  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/"
          element={
            <LandingPage theme={theme} toggleTheme={toggleTheme} />
          }
        />

        <Route
          path="/login"
          element={
            <AuthPage
              type="login"
              theme={theme}
              toggleTheme={toggleTheme}
            />
          }
        />

        <Route
          path="/signup"
          element={
            <AuthPage
              type="signup"
              theme={theme}
              toggleTheme={toggleTheme}
            />
          }
        />

        <Route
          path="/dashboard/*"
          element={
            <Dashboard theme={theme} toggleTheme={toggleTheme} />
          }
        />

        <Route
          path="*"
          element={
            <LandingPage theme={theme} toggleTheme={toggleTheme} />
          }
        />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
