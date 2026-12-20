import { CommonModule } from '@angular/common';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LucideArrowLeft } from '@lucide/angular';
import { ApiService } from '../../../core/api.service.js';
import { Product } from '../../../core/models.js';
import { compareByName } from '../../../core/sorting.utils.js';
import {
  ProductInfoModalComponent,
  ProductInfoModalData,
} from '../product-info-modal/product-info-modal.component.js';

@Component({
  selector: 'app-product-detail-page',
  standalone: true,
  imports: [CommonModule, RouterLink, ProductInfoModalComponent, LucideArrowLeft],
  templateUrl: './product-detail-page.component.html',
  styleUrl: './product-detail-page.component.scss',
})
export class ProductDetailPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(ApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly isLoading = signal<boolean>(true);
  readonly notFound = signal<boolean>(false);
  readonly modalData = signal<ProductInfoModalData | null>(null);

  private currentRequestId = 0;

  ngOnInit(): void {
    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const productId = params.get('id');
        if (!productId) {
          this.isLoading.set(false);
          this.notFound.set(true);
          this.modalData.set(null);
          return;
        }
        void this.loadProduct(productId);
      });
  }

  async loadProduct(productId: string): Promise<void> {
    const requestId = ++this.currentRequestId;
    this.isLoading.set(true);
    this.notFound.set(false);

    try {
      const [prods, groups, locs, units, stores] = await Promise.all([
        this.api.getProducts(true),
        this.api.getGroups(),
        this.api.getLocations(),
        this.api.getUnits(),
        this.api.getStores(),
      ]);

      let target = prods.find((p) => p.id === productId) ?? null;
      if (!target && typeof this.api.getProduct === 'function') {
        try {
          target = await this.api.getProduct(productId);
        } catch {
          target = null;
        }
      }

      if (requestId !== this.currentRequestId) return;

      if (!target) {
        this.notFound.set(true);
        this.modalData.set(null);
        return;
      }

      const allProducts = prods.some((p) => p.id === target!.id)
        ? prods.map((p) => (p.id === target!.id ? target! : p))
        : [target, ...prods];

      this.modalData.set({
        product: target,
        allProducts,
        productGroups: [...groups].sort(compareByName),
        locations: [...locs].sort(compareByName),
        units: [...units].sort(compareByName),
        stores: [...stores].sort(compareByName),
      });
    } catch {
      if (requestId !== this.currentRequestId) return;
      this.notFound.set(true);
      this.modalData.set(null);
    } finally {
      if (requestId === this.currentRequestId) {
        this.isLoading.set(false);
      }
    }
  }

  onProductSaved(result: { product: Product; isNew: boolean }): void {
    const current = this.modalData();
    if (!current) return;

    if (result.isNew) {
      void this.router.navigate(['/products', result.product.id]);
      return;
    }

    this.modalData.set({
      ...current,
      product: result.product,
      allProducts: current.allProducts.map((p) =>
        p.id === result.product.id ? result.product : p,
      ),
    });
  }
}
