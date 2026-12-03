import { create } from "zustand";
import { persist } from "zustand/middleware";

type ActivitySignupViewState = {
  finalRosterByActivity: Record<string, boolean>;
  hasHydrated: boolean;
  setFinalRosterOnly: (activityId: string, value: boolean) => void;
  setHasHydrated: (value: boolean) => void;
};

/** Persists each activity's signup/final-roster view preference in this browser. */
export const useActivitySignupViewStore = create<ActivitySignupViewState>()(
  persist(
    (set) => ({
      finalRosterByActivity: {},
      hasHydrated: false,
      setFinalRosterOnly: (activityId, value) =>
        set((state) => ({
          finalRosterByActivity: { ...state.finalRosterByActivity, [activityId]: value },
        })),
      setHasHydrated: (value) => set({ hasHydrated: value }),
    }),
    {
      name: "ttz-activity-signup-view",
      skipHydration: true,
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    },
  ),
);
