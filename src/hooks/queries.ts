import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useApp } from "@/stores/app";

export function useWorkspaceInfo() {
  const root = useApp((s) => s.workspace?.root);
  return useQuery({
    queryKey: ["workspace-info", root],
    queryFn: async () => {
      const info = await api.workspaceInfo();
      useApp.getState().setWorkspace(info);
      return info;
    },
    enabled: Boolean(root),
  });
}

export function useTree(path: string, filter: "all" | "media" | "text" = "all", enabled = true) {
  const root = useApp((s) => s.workspace?.root);
  return useQuery({
    queryKey: ["tree", root, path, filter],
    queryFn: () => api.tree(path, filter),
    enabled: Boolean(root) && enabled,
  });
}

export function useVcsStatus() {
  const root = useApp((s) => s.workspace?.root);
  return useQuery({ queryKey: ["vcs", "status", root], queryFn: api.vcsStatus, enabled: Boolean(root) });
}

export function useVcsLog(path?: string, limit = 100) {
  const root = useApp((s) => s.workspace?.root);
  return useQuery({
    queryKey: ["vcs", "log", root, path ?? "", limit],
    queryFn: () => api.vcsLog(path, limit),
    enabled: Boolean(root),
  });
}

export function useTools() {
  return useQuery({ queryKey: ["tools"], queryFn: api.toolsList, staleTime: 60_000 });
}

export function useFileText(path: string | null) {
  const root = useApp((s) => s.workspace?.root);
  return useQuery({
    queryKey: ["file", path, root],
    queryFn: () => api.readText(path!),
    enabled: Boolean(root && path),
  });
}

export function useLibrary() {
  const root = useApp((s) => s.workspace?.root);
  return useQuery({ queryKey: ["library", root], queryFn: api.libraryList, enabled: Boolean(root) });
}
