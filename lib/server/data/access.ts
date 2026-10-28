import { readAuthJson } from "@/lib/server/auth/http";
import { currentStoredIdentity } from "@/lib/server/auth/session-store";
import {
  createDraftProfile, createSourceFragment, deleteDraftProfile, deleteSourceFragment,
  getOwnedResource, listOwnedChildren, listOwnedResources, patchDraftProfile,
  type DataResource, type ResourceCursor,
} from "./client";

type Page = ResourceCursor & { limit?: number };
type ParentResource = "training_profiles" | "training_sessions";

// Each public entry point resolves the shared session and verifies the provider
// again. Never accept a caller-supplied identity, owner field or bearer header.
export async function getRequestOwnedResource(request: Request, name: DataResource, id: string) {
  return getOwnedResource(await currentStoredIdentity(request), name, id);
}

export async function listRequestOwnedResources(request: Request, name: DataResource, options: Page = {}) {
  return listOwnedResources(await currentStoredIdentity(request), name, options);
}

export async function listRequestOwnedRelated(request: Request, parentResource: ParentResource, parentId: string, name: DataResource, options: Page = {}) {
  return listOwnedChildren(await currentStoredIdentity(request), parentResource, parentId, name, options);
}

// JSON parsing enforces same-origin writes, content type and the 8 KB limit.
// The client validates every input field at runtime; these assertions only
// bridge the untrusted JSON type to its typed API and confer no trust.
export async function createRequestOwnedDraft(request: Request) {
  const input = await readAuthJson(request);
  return createDraftProfile(await currentStoredIdentity(request), input as Parameters<typeof createDraftProfile>[1]);
}

export async function patchRequestOwnedDraft(request: Request, id: string) {
  const input = await readAuthJson(request);
  return patchDraftProfile(await currentStoredIdentity(request), id, input as Parameters<typeof patchDraftProfile>[2]);
}

export async function deleteRequestOwnedDraft(request: Request, id: string) {
  const input = await readAuthJson(request);
  return deleteDraftProfile(await currentStoredIdentity(request), id, input as Parameters<typeof deleteDraftProfile>[2]);
}

export async function createRequestOwnedFragment(request: Request, profileId: string) {
  const input = await readAuthJson(request);
  return createSourceFragment(await currentStoredIdentity(request), profileId, input as Parameters<typeof createSourceFragment>[2]);
}

export async function deleteRequestOwnedFragment(request: Request, profileId: string, id: string) {
  const input = await readAuthJson(request);
  return deleteSourceFragment(await currentStoredIdentity(request), profileId, id, input as Parameters<typeof deleteSourceFragment>[3]);
}
