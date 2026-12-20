export type ProductInfoActionId =
  | 'share'
  | 'relations'
  | 'stock'
  | 'history'
  | 'addToShopping'
  | 'duplicate'
  | 'edit';

export interface ProductInfoActionDefinition {
  id: ProductInfoActionId;
  label: string;
  title: string;
  ariaLabel: string;
  cssClass: string;
}

export interface ProductInfoActionState {
  hasProduct: boolean;
  shareState: 'idle' | 'copied' | 'error';
}

export function buildProductInfoShareUrl(productId: string, origin?: string): string {
  const baseOrigin =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  const path = `/products/${encodeURIComponent(productId)}`;
  return baseOrigin ? `${baseOrigin}${path}` : path;
}

export function buildProductInfoActions(
  state: ProductInfoActionState,
): ProductInfoActionDefinition[] {
  const actions: ProductInfoActionDefinition[] = [
    {
      id: 'relations',
      label: 'Relations',
      title: 'Product relations',
      ariaLabel: 'Product relations',
      cssClass: 'btn-relations',
    },
    {
      id: 'stock',
      label: 'Stock',
      title: 'Product stock',
      ariaLabel: 'Product stock',
      cssClass: 'btn-stock',
    },
    {
      id: 'history',
      label: 'History',
      title: 'Product history',
      ariaLabel: 'Product history',
      cssClass: 'btn-history',
    },
  ];

  if (state.hasProduct) {
    const shareLabel =
      state.shareState === 'copied'
        ? 'Copied'
        : state.shareState === 'error'
          ? 'Copy failed'
          : 'Share';
    const shareTitle =
      state.shareState === 'copied'
        ? 'Product link copied to clipboard'
        : state.shareState === 'error'
          ? 'Failed to copy product link'
          : 'Copy link to product';

    actions.push(
      {
        id: 'addToShopping',
        label: 'Add to shopping list',
        title: 'Add to shopping list',
        ariaLabel: 'Add to shopping list',
        cssClass: 'btn-add-to-shopping',
      },
      {
        id: 'duplicate',
        label: 'Duplicate',
        title: 'Duplicate product',
        ariaLabel: 'Duplicate product',
        cssClass: 'btn-duplicate-product',
      },
      {
        id: 'share',
        label: shareLabel,
        title: shareTitle,
        ariaLabel: shareTitle,
        cssClass:
          state.shareState === 'copied'
            ? 'btn-share-product is-copied'
            : state.shareState === 'error'
              ? 'btn-share-product is-error'
              : 'btn-share-product',
      },
    );
  }

  actions.push({
    id: 'edit',
    label: 'Edit',
    title: 'Edit product',
    ariaLabel: 'Edit product',
    cssClass: 'btn-switch-edit',
  });

  return actions;
}
