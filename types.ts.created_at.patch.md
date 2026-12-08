# Required additions to `server/admin/types.ts`

The full `server/admin/types.ts` source was not available in the uploaded/pasted files, so this contains the exact interface additions rather than a reconstructed full file.

Add `created_at: string;` immediately after `id: number;` in each of these interfaces:

```ts
export interface AdminRouteRecord {
  id: number;
  created_at: string;
  // keep all existing properties unchanged
}

export interface AdminTransitPointRecord {
  id: number;
  created_at: string;
  // keep all existing properties unchanged
}

export interface AdminTransportTypeRecord {
  id: number;
  created_at: string;
  // keep all existing properties unchanged
}
```
