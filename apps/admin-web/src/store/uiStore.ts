import { create } from 'zustand';

interface UIState {
  isSidebarOpen: boolean;
  theme: 'light' | 'dark';
  toggleSidebar: () => void;
  setSidebarOpen: (isOpen: boolean) => void;
  toggleTheme: () => void;
  setTheme: (theme: 'light' | 'dark') => void;
}

export const useUIStore = create<UIState>((set) => ({
  isSidebarOpen: true,
  // Check local storage or system preference for initial theme
  theme: (localStorage.getItem('admin_theme') as 'light' | 'dark') || 
         (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  
  toggleSidebar: () => set((state) => ({ isSidebarOpen: !state.isSidebarOpen })),
  
  setSidebarOpen: (isOpen) => set({ isSidebarOpen: isOpen }),
  
  toggleTheme: () => set((state) => {
    const newTheme = state.theme === 'light' ? 'dark' : 'light';
    localStorage.setItem('admin_theme', newTheme);
    document.documentElement.setAttribute('data-theme', newTheme); // For CSS variables
    return { theme: newTheme };
  }),
  
  setTheme: (theme) => {
    localStorage.setItem('admin_theme', theme);
    document.documentElement.setAttribute('data-theme', theme);
    set({ theme });
  }
}));
