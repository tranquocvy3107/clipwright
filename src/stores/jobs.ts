import { create } from "zustand";
import type { JobInfo } from "@/lib/types";

interface JobsStore {
  jobs: Record<string, JobInfo>;
  upsert: (job: JobInfo) => void;
  setAll: (jobs: JobInfo[]) => void;
}

export const useJobs = create<JobsStore>((set) => ({
  jobs: {},
  upsert: (job) => set((s) => ({ jobs: { ...s.jobs, [job.id]: job } })),
  setAll: (jobs) => set({ jobs: Object.fromEntries(jobs.map((j) => [j.id, j])) }),
}));

export function latestJobFor(jobs: Record<string, JobInfo>, kind: string, subject: string): JobInfo | undefined {
  return Object.values(jobs)
    .filter((j) => j.kind === kind && j.subject === subject)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
}
