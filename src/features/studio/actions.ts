import { create } from "zustand";
import { useApp } from "@/stores/app";

export const useStudioUi = create<{ newProjectOpen: boolean; setNewProjectOpen: (v: boolean) => void }>((set) => ({
  newProjectOpen: false,
  setNewProjectOpen: (newProjectOpen) => set({ newProjectOpen }),
}));

export const studioActions = {
  newProject: () => {
    useApp.getState().setView("studio");
    useStudioUi.getState().setNewProjectOpen(true);
  },
};
