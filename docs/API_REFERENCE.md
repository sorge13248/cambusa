# API Reference Specification — Cambusa

All endpoints are hosted under the global prefix `/api` (with the exception of `/health`).
Unless marked public, endpoints require session cookies (`cambusa_at` / `cambusa_it`) and an active household identifier passed via the `X-Household-Id` header.

---

## 1. Global Conventions

### 1.1 Tenant Context Header
Most domain endpoints require the tenant identifier:
```http
X-Household-Id: <uuid>
```
If omitted or the user is not an active member of the specified household, the API responds with `403 Forbidden`.

### 1.2 Error Response Format
All errors follow standard RFC 7807 JSON schemas:
```json
{
  "statusCode": 400,
  "message": "Product name is required",
  "error": "Bad Request"
}
```

---

## 2. Health & Status

### `GET /health`
- **Auth**: None (Public, `@BypassMaintenance()`)
- **Response**: `200 OK`
```json
{
  "status": "ok",
  "service": "cambusa-backend",
  "maintenance": false,
  "timestamp": "2026-11-23T10:45:00.000Z"
}
```

### `GET /api/maintenance/status`
- **Auth**: None (Public, `@BypassMaintenance()`)
- **Headers**: `Cache-Control: no-store`
- **Description**: Reports whether the backend is currently in maintenance mode (e.g., during a scheduled backup). All other `/api/*` endpoints return `503 Service Unavailable` with `code: "MAINTENANCE_MODE"` and `Retry-After` while `maintenance` is `true`.
- **Response**: `200 OK`
```json
{
  "maintenance": false,
  "startedAt": null,
  "reason": null,
  "retryAfterSeconds": 5
}
```

---

## 3. Authentication & Profile (`/api/auth`)

### `GET /api/auth/login`
- **Auth**: None (Public)
- **Description**: Generates PKCE challenge and redirects to OIDC provider login.

### `GET /api/auth/oidc/callback`
- **Auth**: None (Public)
- **Description**: Exchanges OIDC authorization code for tokens, sets HttpOnly cookies, and redirects to frontend.

### `GET /api/auth/me`
- **Auth**: Required (`BearerJwtGuard`)
- **Description**: Returns current authenticated user (including display name, email, and OIDC profile picture URL), household memberships, and pending invitations.
- **Response**:
  ```json
  {
    "user": {
      "id": "e9324d27-4648-4394-bb9e-315147be15e3",
      "email": "user@example.com",
      "displayName": "John Doe",
      "pictureUrl": "https://avatar.example.com/photo.webp",
      "isAdmin": false
    },
    "households": [
      {
        "id": "787c800c-bce0-4284-82f5-b3e10884df00",
        "name": "Main Home",
        "role": "owner",
        "isOwner": true,
        "memberCount": 2
      }
    ],
    "activeHouseholdId": "787c800c-bce0-4284-82f5-b3e10884df00",
    "pendingInvitationsCount": 0
  }
  ```

### `POST /api/auth/logout`
- **Auth**: Required
- **Description**: Clears session cookies and invalidates session.

### `POST /api/auth/refresh`
- **Auth**: Required (refresh token cookie `cambusa_rt`)
- **Description**: Refreshes user access token in the background, rotating session cookies silently.

---

## 4. Household Management (`/api/households`)

### `GET /api/households`
- **Description**: Lists all households the authenticated user belongs to.

### `POST /api/households`
- **Body**: `{ "name": "New Home" }`
- **Description**: Creates a new household. The creating user is automatically designated as `owner`.

### `PUT /api/households/:id`
- **Body**: `{ "name": "Updated Name" }`
- **Description**: Renames the specified household. **Strict Permission**: Only the household owner can rename the household. Requests by non-owners return `403 Forbidden`.

### `DELETE /api/households/:id`
- **Description**: Permanently deletes the household, memberships, invitations, and cascaded data. **Strict Permission**: Only the household owner can delete the household. Requests by non-owners return `403 Forbidden`.

### `GET /api/households/:id/members`
- **Description**: Lists members belonging to the household.

### `POST /api/households/:id/invitations`
- **Body**: `{ "email": "roommate@example.com", "role": "member" }`
- **Description**: Sends an invitation to join the household. (Owner only).

### `DELETE /api/households/:id/invitations/:inviteId`
- **Description**: Revokes a pending invitation. (Owner only).

### `GET /api/households/invitations/pending`
- **Description**: Lists pending invitations directed to the current authenticated user's email address.

### `POST /api/households/invitations/:inviteId/accept`
- **Description**: Accepts an invitation and adds the user to the household.

### `POST /api/households/invitations/:inviteId/decline`
- **Description**: Declines and removes an invitation.

---

## 5. Catalogs (`/api/catalogs`)

All catalog list endpoints for quantity units, product groups, locations, and stores are consistently sorted alphabetically by `name` (case-insensitive). Store aisles are sorted numerically by the user-defined `sortOrder` ascending (with alphabetical `name` tie-breaker).

- `GET /api/catalogs/units`: List quantity units for household, sorted alphabetically by `name`.
- `POST /api/catalogs/units`: Create quantity unit.
- `GET /api/catalogs/groups`: List categories / product groups, sorted alphabetically by `name`.
- `POST /api/catalogs/groups`: Create product group.
- `GET /api/catalogs/locations`: List storage locations (e.g. Fridge, Pantry, Freezer with `isFreezer` flag), sorted alphabetically by `name`.
- `POST /api/catalogs/locations`: Create storage location.
- `GET /api/catalogs/stores`: List stores / supermarkets, sorted alphabetically by `name`.
- `POST /api/catalogs/stores`: Create store.
- `PUT /api/catalogs/stores/:id`: Update store details.
- `DELETE /api/catalogs/stores/:id`: Delete store and associated aisles.
- `GET /api/catalogs/aisles`: List all aisles for the active household, sorted numerically by `sortOrder`.
- `GET /api/catalogs/stores/:storeId/aisles`: List aisles for a specific store, sorted numerically by `sortOrder`.
- `POST /api/catalogs/stores/:storeId/aisles`: Create an aisle in a store (`{ name: string }`).
- `PUT /api/catalogs/aisles/:id`: Update aisle details (`{ name?: string, sortOrder?: number }`).
- `DELETE /api/catalogs/aisles/:id`: Delete an aisle and record a deletion tombstone.
- `POST /api/catalogs/stores/:storeId/aisles/reorder`: Reorder aisles via drag-and-drop (`{ aisleIds: string[] }`).
- `GET /api/catalogs/custom-fields`: List product custom field definitions for the active household, sorted numerically by `sortOrder`.
- `POST /api/catalogs/custom-fields`: Create a product custom field (`{ name, description?, placeholder?, type, defaultValue? }`).
- `PUT /api/catalogs/custom-fields/:id`: Update a product custom field definition.
- `DELETE /api/catalogs/custom-fields/:id`: Delete a product custom field and record a deletion tombstone.
- `POST /api/catalogs/custom-fields/reorder`: Reorder product custom fields via drag-and-drop (`{ fieldIds: string[] }`).

---

## 6. Products (`/api/products`)

### `GET /api/products`
- **Query Params**:
  - `groupId` (optional): Filter by category.
  - `search` (optional): Search query matching product name or barcode.
  - `includeRollup` (optional, default `true`): Calculates aggregated stock including all recursive descendants.
  - `includeInactive` (optional, default `false`): Includes deactivated products (used when resolving historical or inactive items in pantry stock).
- **Description**: Returns products along with breadcrumb paths, direct stock, and rollup stock.

### `GET /api/products/:id`
- **Description**: Retrieves single product details including ancestors array, store associations, and inventory.

### `POST /api/products`
- **Body**:
```json
{
  "name": "Organic Extra Virgin Olive Oil 1L",
  "description": "<p>Cold-pressed Tuscan olive oil.</p>",
  "barcodes": ["8001234567890", "8009876543210"],
  "cannotBeFrozen": true,
  "openLocationId": "loc-uuid-pantry",
  "moveOnOpen": true,
  "defaultStoreId": "store-uuid-coop",
  "dueType": "best_before",
  "defaultBestBeforeDays": 365,
  "defaultBestBeforeDaysAfterOpen": 60,
  "defaultBestBeforeDaysAfterFreezing": null,
  "defaultBestBeforeDaysAfterThawing": null,
  "minStockAmount": 2,
  "treatOpenedAsOutOfStock": true,
  "productGroupId": "group-uuid",
  "defaultLocationId": "loc-uuid-cellar",
  "quStockId": "qu-uuid",
  "parentProductId": "parent-product-uuid"
}
```
- **Description**: Creates a new catalog product. If `cannotBeFrozen: true`, `defaultBestBeforeDaysAfterFreezing` and `defaultBestBeforeDaysAfterThawing` are forced to `null`, and assigning `defaultLocationId` or `openLocationId` to a freezer location (`isFreezer: true`) is rejected with `400 Bad Request`.

### `PUT /api/products/:id`
- **Description**: Updates product metadata. Rejects cyclic parent relationships. If `cannotBeFrozen: true`, `defaultBestBeforeDaysAfterFreezing` and `defaultBestBeforeDaysAfterThawing` are forced to `null`, setting `defaultLocationId` or `openLocationId` to a freezer location is rejected with `400 Bad Request`, and enabling `cannotBeFrozen` while existing stock items are stored in a freezer location is rejected with `400 Bad Request`.

### `DELETE /api/products/:id`
- **Description**: Deletes product, associated picture files, and writes record to `sync_tombstones`.

### `GET /api/products/pictures/:fileName`
- **Description**: Streams the stored WebP product picture with `Content-Type: image/webp` and immutable caching headers (`Cache-Control: public, max-age=31536000, immutable`). Publicly accessible without session authentication so HTML `<img>` elements can display product pictures directly.

### `POST /api/products/:id/picture`
- **Body**: `multipart/form-data` with `file` and optional `rotation` (`0`, `90`, `180`, `270`).
- **Description**: Uploads a photo, applies EXIF auto-orientation (plus any explicit `rotation` in multiples of 90°), optimizes and transcodes to WebP (`1200x1200px` max, quality 85) in `uploads/products/<uuid>.webp`, and appends filename to `pictureFileNames`.

### `POST /api/products/:id/picture/:fileName/rotate`
- **Body**: `{ "degrees": 90 }` (multiple of `90`: `0`, `90`, `180`, `270`).
- **Description**: Rotates an existing product picture clockwise by `degrees`, writes a new cache-busting WebP file in `uploads/products/`, removes the old file, replaces its entry in `pictureFileNames` at the same index, and returns `{ "fileName", "url", "pictures" }`. Frontend edits queue rotations offline-first via `sync_queue` (`picture_rotation`) and replay them through `POST /api/sync` (`changes.pictureRotations`).

### `DELETE /api/products/:id/picture/:fileName`
- **Description**: Removes specific image file from disk and deletes reference from product's `pictureFileNames` array.

### `PUT /api/products/:id/pictures/order`
- **Body**: `{ "pictureFileNames": ["uuid1.webp", "uuid2.webp"] }`
- **Description**: Updates the ordering of product pictures. The first photo is considered primary across the UI.

### `GET /api/products/:id/ratings`
- **Description**: Returns the authenticated user's star rating (`myRating`: `1..5 | null`), total `memberCount` for the active household, and `otherMembersRatings` (each other household member's `userId`, `displayName`, OIDC `pictureUrl`, `rating`, and `updatedAt`).

### `PUT /api/products/:id/rating`
- **Body**: `{ "rating": 4 }` (`null` or integer `1` to `5`)
- **Description**: Upserts or clears the authenticated user's star rating for the specified product within the active household. Rejects out-of-range or non-integer values with `400 Bad Request`.

---

## 7. Pantry Stock (`/api/stock`)

### `GET /api/stock`
- **Query Params**:
  - `locationId` (optional): Filter by location.
  - `dueSoonDays` (optional): Threshold in days for marking stock items with `due_soon` urgency. If omitted, automatically resolves from the authenticated user's configured Next scan horizon (`nextExpiringDays`), defaulting to 5 days.
  - `sort`: Default is `bestBeforeDate ASC`.
- **Description**: Returns all pantry inventory items with computed `urgency` flags (`expired`, `due_soon`, `approaching`, `good`, `none`), `productPictureFileNames`, and `daysUntilExpiration`.

### `POST /api/stock`
- **Body**:
```json
{
  "productId": "product-uuid",
  "amount": 2,
  "bestBeforeDate": "2026-12-05",
  "locationId": "loc-uuid",
  "price": 1.59,
  "note": "On sale"
}
```
- **Description**: Adds inventory to the pantry. If `bestBeforeDate` is omitted, it is automatically calculated from today using `defaultBestBeforeDaysAfterFreezing` when the target location is a freezer (`isFreezer: true`) and that field is set (`> 0`), or `defaultBestBeforeDays` otherwise. If the product has `cannotBeFrozen: true`, specifying a freezer location (or resolving a default freezer location) is rejected with `400 Bad Request`.

### `PUT /api/stock/:id`
- **Description**: Updates attributes of a specific stock inventory batch (quantity, expiration date, storage location, purchase price, notes, opened state, and alert visibility). Rejects assignment to a freezer location if the product is marked as `cannotBeFrozen: true` with `400 Bad Request`.
- **Body**:
```json
{
  "amount": 2,
  "bestBeforeDate": "2027-01-15",
  "locationId": "location-uuid",
  "price": 3.49,
  "note": "Bulk discount purchase",
  "isOpen": false,
  "openedDate": null,
  "hideFromAlerts": false
}
```

### `POST /api/stock/:id/consume`
- **Body**: `{ "amount": 1, "isSpoiled": false }`
- **Description**: Consumes specified amount from stock item. If `isSpoiled: true`, records spoiled inventory event. Automatically deletes the item if quantity drops to 0.

### `POST /api/stock/:id/toggle-open`
- **Description**: Toggles opened state. Recalculates `bestBeforeDate` using product's `defaultBestBeforeDaysAfterOpen` policy (capped so it never exceeds the item's existing `bestBeforeDate`) and automatically moves to `openLocationId` if `moveOnOpen` is enabled.

### `POST /api/stock/transfer`
- **Body**:
```json
{
  "stockItemId": "stock-uuid",
  "locationId": "destination-location-uuid"
}
```
- **Description**: Relocates stock item to target location.
  - **Constraint Validation**: If target location has `isFreezer: true` and the product has `cannotBeFrozen: true`, the transfer is rejected with `400 Bad Request` ("This product cannot be stored in a freezer location").
  - **Date Recalculation**: If moved from a non-freezer location to a freezer location, expiration date is recalculated using `defaultBestBeforeDaysAfterFreezing`. If moved out of a freezer location to a non-freezer location, expiration date is recalculated using `defaultBestBeforeDaysAfterThawing`, capped so it never exceeds the item's existing `bestBeforeDate`. Moving between two freezer locations preserves the existing expiration date without recalculation.

### `DELETE /api/stock/:id`
- **Description**: Deletes item and writes to `sync_tombstones`.

---

## 8. Shopping Lists (`/api/shopping-list`)

### `GET /api/shopping-list/lists`
- **Description**: Lists all shopping lists belonging to the household.

### `POST /api/shopping-list/lists`
- **Body**: `{ "name": "Weekly Groceries", "storeId": "store-uuid" }`
- **Description**: Creates a new shopping list with optional store association.

### `POST /api/shopping-list/reorder`
- **Body**: `{ "listIds": ["list-uuid-1", "list-uuid-2"] }`
- **Description**: Reorders shopping lists within the active household by updating their sequential `sortOrder` values.

### `PUT /api/shopping-list/lists/:id`
- **Body**: `{ "name": "Updated Name", "storeId": "store-uuid" }`
- **Description**: Updates list name and associated store.

### `DELETE /api/shopping-list/lists/:id`
- **Description**: Deletes shopping list and all items contained within it.

### `GET /api/shopping-list/items`
- **Query Params**:
  - `shoppingListId` (optional): Filter by target shopping list.
- **Description**: Returns shopping items with linked product stock information, photo thumbnails, earliest expiration dates, store pricing, and aisle details. Store aisles are resolved strictly when that store is associated with the shopping list being consulted (`ShoppingList.storeId`). If the shopping list is not associated with any store, store aisles are not used (`aisle` and `aisleOrder` are `null`). Results are sorted by `aisleOrder ASC, aisle ASC, sortOrder ASC, productName ASC`.

### `POST /api/shopping-list/items`
- **Body**:
```json
{
  "shoppingListId": "list-uuid",
  "productId": "product-uuid",
  "customName": null,
  "amount": 2,
  "storeId": "store-uuid",
  "note": "Prefer organic"
}
```
- **Description**: Adds catalog product or uncataloged custom item (`customName`) to shopping list.

### `POST /api/shopping-list/items/reorder`
- **Body**: `{ "itemIds": ["item-uuid-1", "item-uuid-2"] }`
- **Description**: Reorders items within the shopping list by updating their `sortOrder` values according to the submitted ID sequence.

### `PUT /api/shopping-list/items/:id`
- **Body**:
```json
{
  "amount": 3,
  "storeId": "store-uuid",
  "note": "Updated preference"
}
```
- **Description**: Updates an existing shopping list item in-place.

### `PUT /api/shopping-list/items/:id/done`
- **Body**: `{ "done": true }`
- **Description**: Toggles item strikethrough state in the shopping list. **CRITICAL INVARIANT**: This action NEVER mutates pantry inventory or creates stock records.

### `GET /api/shopping-list/missing-products`
- **Description**: Returns all active products where aggregated pantry stock (including the product itself and all descendants at any nesting depth) is below `minStockAmount` (respecting `treatOpenedAsOutOfStock`).

### `POST /api/shopping-list/auto-add-missing`
- **Body**: `{ "shoppingListId": "list-uuid", "productIds": ["prod-1", "prod-2"] }`
- **Description**: Appends missing products to the specified shopping list.

### `DELETE /api/shopping-list/items/done`
- **Query Params**: `shoppingListId` (optional).
- **Description**: Clears completed items from the shopping list.

---

## 9. Saved Filters (`/api/saved-filters`)

- `GET /api/saved-filters`: Retrieves saved 1-click pantry filter presets.
- `POST /api/saved-filters`: Creates a named filter preset.
- `DELETE /api/saved-filters/:id`: Deletes a filter preset.

---

## 10. Meal Planner (`/api/planner`)

- `GET /api/planner`: Lists meal plan entries for the active household. Supports optional `startDate` and `endDate` (`YYYY-MM-DD`) query parameters.
- `POST /api/planner`: Creates a meal plan entry (`date`, `mealSlot`, `productId`, optional `sortOrder`), automatically recording `userId` from the authenticated user.
- `DELETE /api/planner/:id`: Deletes a meal plan entry scoped to the active household and writes a `SyncTombstone` (`entityType: 'meal_plan_entry'`).

---

## 11. User Profile & Integrations (`/api/profile`)

### `GET /api/profile`
- **Auth**: Required (`BearerJwtGuard`)
- **Description**: Retrieves current user account details, Next horizon settings, Mealie integration status, and active API keys list (with keys masked as prefixes).

### `POST /api/profile/api-keys`
- **Auth**: Required (`BearerJwtGuard`)
- **Body**: `{ "name": "Home Assistant Wall Panel" }`
- **Response**: `201 Created`
```json
{
  "id": "key-uuid",
  "name": "Home Assistant Wall Panel",
  "keyPrefix": "cambusa_ak_49f8...",
  "rawKey": "cambusa_ak_49f8d16782...",
  "createdAt": "2026-11-23T12:00:00.000Z"
}
```
- **Description**: Generates a new 256-bit cryptographically secure API key. The `rawKey` is revealed **only once** in this response; subsequent fetches expose only `keyPrefix`.

### `DELETE /api/profile/api-keys/:id`
- **Auth**: Required (`BearerJwtGuard`)
- **Description**: Permanently revokes the specified API key. Revocation is immediate.

### `PUT /api/profile/settings`
- **Auth**: Required (`BearerJwtGuard`)
- **Body**:
```json
{
  "nextExpiringDays": 7,
  "mealieUrl": "https://mealie.home.arpa",
  "mealieApiToken": "mealie-token-here",
  "notificationEmail": "user@example.com",
  "emailNotificationsEnabled": true,
  "notificationTime": "06:00"
}
```
- **Description**: Updates user personal preferences, Next engine scan horizon (1-365 days), Mealie instance credentials, and daily morning email digest preferences (recipient email, enable/disable toggle, and 24-hour dispatch time).

### `POST /api/profile/notifications/test`
- **Auth**: Required (`BearerJwtGuard`)
- **Body**: `{}`
- **Response**: `200 OK`
```json
{
  "ok": true,
  "message": "Test notification email sent to user@example.com"
}
```
- **Description**: Triggers an immediate test dispatch of the daily morning digest email with graphical summary cards and embedded CID product photos to verify SMTP configuration and inbox delivery.

### `POST /api/profile/notifications/test-meal-slot`
- **Auth**: Required (`BearerJwtGuard`)
- **Body**: `{ "mealSlot": "breakfast" | "morning_snack" | "lunch" | "afternoon_snack" | "dinner" }`
- **Response**: `200 OK`
- **Description**: Triggers an immediate test dispatch of the Meal Planner slot email for all households the user belongs to, using the same pantry card format and embedded product thumbnails.

### `POST /api/profile/mealie/test`
- **Auth**: Required (`BearerJwtGuard`)
- **Body**:
```json
{
  "url": "https://mealie.home.arpa",
  "token": "mealie-token-here"
}
```
- **Response**:
```json
{
  "ok": true,
  "version": "v1.4.0",
  "recipeCount": 85
}
```
- **Description**: Tests connectivity, token validity, and recipe count against the configured Mealie instance.

---

## 12. Next Engine Feed (`/api/next`)

### `GET /api/next`
- **Auth**: Required (Session cookies OR `X-API-Key: cambusa_ak_...` OR `Authorization: Bearer cambusa_ak_...`)
- **Query Parameters**:
  - `householdId` (optional): Target household UUID. Defaults to user's active/default household.
  - `days` (optional): Scan horizon in days. Defaults to user's configured `nextExpiringDays` (or 5).
- **Response**: `200 OK`
```json
{
  "summary": {
    "expiredCount": 2,
    "expiringSoonCount": 4,
    "totalUniqueProductsInStock": 28,
    "totalStockItems": 64.5,
    "configuredDays": 7
  },
  "expired": [
    {
      "id": "stock-uuid-1",
      "productId": "prod-uuid-1",
      "productName": "Whole Milk",
      "productPictureFileName": "prod-uuid-1-0.webp",
      "amount": 1,
      "quantityUnit": "Bottle",
      "location": "Kitchen Refrigerator",
      "bestBeforeDate": "2026-11-20",
      "isOpened": true,
      "daysOverdue": 3
    }
  ],
  "expiringSoon": [
    {
      "id": "stock-uuid-2",
      "productId": "prod-uuid-2",
      "productName": "Greek Yogurt",
      "productPictureFileName": null,
      "amount": 2,
      "quantityUnit": "Cup",
      "location": "Kitchen Refrigerator",
      "bestBeforeDate": "2026-11-25",
      "isOpened": false,
      "daysRemaining": 2
    }
  ],
  "household": {
    "id": "household-uuid",
    "name": "Main Home"
  },
  "generatedAt": "2026-11-23T18:00:00.000Z"
}
```
- **Description**: High-performance dashboard and external integration endpoint. Returns pantry summary analytics (with distinct products counted once), products already past their expiration date, and products expiring within the configured scan horizon. Accessible by external automations (Home Assistant, e-ink displays, cron webhooks) using API keys.

---

## 14. Mealie Integration (`/api/mealie`)

### `GET /api/mealie/status`
- **Auth**: Required (`BearerJwtGuard`)
- **Response**: `200 OK`
```json
{
  "configured": true,
  "mealieUrl": "https://mealie.home.arpa"
}
```
- **Description**: Returns whether the current authenticated user has configured Mealie credentials (`mealieUrl` and `mealieApiToken`) in their profile settings.

### `GET /api/mealie/foods`
- **Auth**: Required (`BearerJwtGuard`)
- **Query Parameters**:
  - `refresh` (optional): `true` or `1` to bypass the 4-hour cache and fetch fresh data directly from Mealie.
- **Response**: `200 OK`
```json
{
  "items": [
    {
      "id": "food-uuid-1",
      "name": "Apple",
      "description": "Fresh fruit"
    },
    {
      "id": "food-uuid-2",
      "name": "Zucchini",
      "description": null
    }
  ],
  "cachedAt": "2026-11-23T12:00:00.000Z",
  "expiresAt": "2026-11-23T16:00:00.000Z"
}
```
- **Description**: Retrieves all foods registered in the user's Mealie instance, sorted alphabetically. Responses are cached in-memory on the backend for 4 hours.

### `GET /api/mealie/recipes`
- **Auth**: Required (`BearerJwtGuard`)
- **Query Parameters**:
  - `refresh` (optional): `true` or `1` to bypass the 4-hour cache.
- **Response**: `200 OK`
```json
{
  "items": [
    {
      "id": "recipe-uuid-1",
      "slug": "margherita-pizza",
      "name": "Margherita Pizza",
      "totalTime": "30 min",
      "image": "recipe-uuid-1.webp"
    }
  ],
  "cachedAt": "2026-11-23T12:00:00.000Z",
  "expiresAt": "2026-11-23T16:00:00.000Z"
}
```
- **Description**: Retrieves all recipes registered in the user's Mealie instance, sorted alphabetically with formatted preparation duration. Cached in-memory for 4 hours.

### `GET /api/mealie/products/:productId/recipes`
- **Auth**: Required (`BearerJwtGuard`, `HouseholdMemberGuard`)
- **Query Parameters**:
  - `refresh` (optional): `true` or `1` to force cache invalidation.
- **Response**: `200 OK`
```json
{
  "configured": true,
  "mealieUrl": "https://mealie.home.arpa",
  "recipes": [
    {
      "id": "recipe-uuid-1",
      "slug": "pasta-al-pomodoro",
      "name": "Pasta al Pomodoro",
      "totalTime": "20 min",
      "imageUrl": "/api/mealie/recipes/recipe-uuid-1/image"
    }
  ],
  "foods": [
    {
      "id": "food-uuid-1",
      "name": "Tomato"
    }
  ],
  "cachedAt": "2026-11-23T12:00:00.000Z",
  "expiresAt": "2026-11-23T16:00:00.000Z"
}
```
- **Description**: Evaluates mapped Mealie foods (`recipeIngredient.food.id IN [...]`) and explicit recipe mappings for the specified product, recursively aggregating mapped foods and recipes inherited from all parent ancestor products. Returns matching recipes with formatted preparation time, proxied image URLs, and all linked food entities. Cached in-memory for 4 hours per product and user, with automatic invalidation upon product modification or when requested via `refresh=true`.

### `GET /api/mealie/recipes/:recipeId/image`
- **Auth**: Required (`BearerJwtGuard`)
- **Headers**: `Cache-Control: public, max-age=86400`, `Content-Type: image/webp`
- **Description**: Proxies recipe thumbnail images from the user's Mealie instance, bypassing browser CORS, mixed-content, and Bearer token restrictions on `<img>` tags.

### `POST /api/sync`
- **Body**:
```json
{
  "lastSyncAt": "2026-11-23T10:00:00.000Z",
  "changes": {
    "products": [],
    "productRatings": [],
    "stock": [],
    "stockHistory": [],
    "shoppingListItems": [],
    "shoppingLists": [],
    "mealPlanEntries": [],
    "dietPlans": [],
    "dietPlanRules": [],
    "catalogs": {
      "units": [],
      "groups": [],
      "locations": [],
      "stores": [],
      "customFields": [],
      "foodTypes": []
    },
    "deletions": [
      {
        "entityType": "stock",
        "entityId": "item-uuid"
      }
    ]
  }
}
```
- **Response**:
```json
{
  "syncedAt": "2026-11-23T10:45:00.000Z",
  "serverChanges": {
    "products": [],
    "productRatings": [],
    "stock": [],
    "stockHistory": [],
    "shoppingListItems": [],
    "shoppingLists": [],
    "mealPlanEntries": [],
    "dietPlans": [],
    "dietPlanRules": [],
    "catalogs": {
      "units": [],
      "groups": [],
      "locations": [],
      "stores": [],
      "customFields": [],
      "foodTypes": []
    }
  },
  "tombstones": [
    {
      "entityType": "stock_item",
      "entityId": "item-uuid",
      "deletedAt": "2026-11-23T10:30:00.000Z"
    }
  ]
}
```
- **Isolation Notes**: `catalogs.foodTypes` and `products[].foodTypeId` are synchronized at the active `householdId` level (converging duplicate offline `foodType.key` creations automatically), whereas `dietPlans` and `dietPlanRules` (along with their `SyncTombstone` records via `userId`) are isolated strictly to `(householdId, currentUser.id)`.

---

## 15. System Administration (`/api/admin`)

All endpoints under `/api/admin` require `@UseGuards(BearerJwtGuard, AdminGuard)` (`user.isAdmin === true`; non-admin requests receive `403 Forbidden`). These endpoints are strictly online-only and are never cached or queued by the PWA offline layer.

### `GET /api/admin/users`
- **Description**: Lists all registered users in the database (`id`, `subject`, `email`, `displayName`, `pictureUrl`, `isAdmin`, `createdAt`, `updatedAt`).

### `PATCH /api/admin/users/:id/admin`
- **Body**: `{ "isAdmin": boolean }`
- **Description**: Grants or revokes global `isAdmin` status for the target user. Self-revocation is rejected with `400 Bad Request` via the web API.

### `GET /api/admin/backups`
- **Description**: Lists `.zip` backup archives in the configured backup directory (`fileName`, `sizeBytes`, `createdAt`, `isPreRestore`), sorted newest first.

### `POST /api/admin/backups`
- **Description**: Triggers an immediate manual backup (`BackupService.runBackup('manual')`) and returns the generated archive metadata.

### `GET /api/admin/backups/:fileName/download`
- **Description**: Streams the specified `.zip` backup archive as an attachment (`Content-Type: application/zip`).

### `DELETE /api/admin/backups/:fileName`
- **Description**: Deletes the specified `.zip` backup archive from the filesystem.

### `GET /api/admin/prompts/:command`
- **Description**: Returns the modular `CliPromptDefinition[]` array registered for the given CLI/admin command (e.g., `restore`) so the frontend renders the exact same confirmation and choice prompts as the CLI.

### `POST /api/admin/restore/from-backup`
- **Body**: `{ "fileName": string, "safetyBackup": boolean }`
- **Description**: Restores the database and uploads from an existing filesystem backup archive and signals the backend to restart cleanly.

### `POST /api/admin/restore/upload`
- **Content-Type**: `multipart/form-data` (`file`: `.zip` archive up to 512 MB, `safetyBackup`: `'true' | 'false'`)
- **Description**: Restores the database and uploads from an uploaded `.zip` backup archive and signals the backend to restart cleanly.
