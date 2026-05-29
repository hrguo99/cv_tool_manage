import React from "react";
import { AuthProvider } from "./contexts/AuthContext.jsx";
import { DataProvider } from "./contexts/DataContext.jsx";
import { UIProvider } from "./contexts/UIContext.jsx";

export function AppProvider({ children, onUserLogin }) {
  return (
    <AuthProvider onUserLogin={onUserLogin}>
      <DataProvider>
        <UIProvider>
          {children}
        </UIProvider>
      </DataProvider>
    </AuthProvider>
  );
}