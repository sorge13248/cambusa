import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { QuickConsumeConfirmModalComponent, QuickConsumeConfirmData } from './quick-consume-confirm-modal.component.js';

describe('QuickConsumeConfirmModalComponent', () => {
  let component: QuickConsumeConfirmModalComponent;
  let fixture: ComponentFixture<QuickConsumeConfirmModalComponent>;
  const mockDialogRef = {
    close: vi.fn(),
  };

  const mockData: QuickConsumeConfirmData = {
    product: { id: 'p1', name: 'Milk', pictureFileNames: ['milk-hero.webp'], active: true } as any,
    stockItem: {
      id: 's1',
      productId: 'p1',
      amount: 2,
      quName: 'bottles',
      bestBeforeDate: '2026-12-01',
      locationName: 'Fridge',
      isOpen: true,
      urgency: 'due_soon',
      daysUntilExpiration: 3,
    } as any,
    timerSeconds: 10,
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [QuickConsumeConfirmModalComponent],
      providers: [
        { provide: DialogRef, useValue: mockDialogRef },
        { provide: DIALOG_DATA, useValue: mockData },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(QuickConsumeConfirmModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should initialize with provided timerSeconds', () => {
    expect(component.remainingSeconds()).toBe(10);
    expect(component.progressPercent()).toBe(100);
  });

  it('should render primary product photo, location, expiration, and opened badge', () => {
    const el: HTMLElement = fixture.nativeElement;
    const img = el.querySelector('img.hero-image') as HTMLImageElement | null;
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe('/api/products/pictures/milk-hero.webp');
    expect(el.textContent).toContain('Milk');
    expect(el.textContent).toContain('Fridge');
    expect(el.textContent).toContain('In 3 days');
    expect(el.textContent).toContain('Opened');
    expect(el.textContent).toContain('2 bottles');
    expect(el.querySelector('.info-tile.urgency-due_soon')).not.toBeNull();
  });

  it('should fall back to placeholder when image errors or is missing', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.hero-placeholder')).toBeNull();

    component.onImageError();
    fixture.detectChanges();

    expect(el.querySelector('img.hero-image')).toBeNull();
    expect(el.querySelector('.hero-placeholder')).not.toBeNull();
  });

  it('should render fallback location and never expires when absent', async () => {
    await TestBed.resetTestingModule();
    const fallbackData: QuickConsumeConfirmData = {
      product: { id: 'p2', name: 'Salt', pictureFileNames: [], active: true } as any,
      stockItem: {
        id: 's2',
        productId: 'p2',
        amount: 1,
        bestBeforeDate: null,
        locationName: null,
        isOpen: false,
        urgency: 'none',
        daysUntilExpiration: null,
      } as any,
      timerSeconds: 10,
    };

    await TestBed.configureTestingModule({
      imports: [QuickConsumeConfirmModalComponent],
      providers: [
        { provide: DialogRef, useValue: mockDialogRef },
        { provide: DIALOG_DATA, useValue: fallbackData },
      ],
    }).compileComponents();

    const customFixture = TestBed.createComponent(QuickConsumeConfirmModalComponent);
    customFixture.detectChanges();
    const el: HTMLElement = customFixture.nativeElement;

    expect(el.querySelector('img.hero-image')).toBeNull();
    expect(el.querySelector('.hero-placeholder')).not.toBeNull();
    expect(el.textContent).toContain('Default storage');
    expect(el.textContent).toContain('Never expires');
    expect(el.textContent).not.toContain('Opened');
    customFixture.componentInstance.ngOnDestroy();
  });

  it('should close with consume on confirm', () => {
    component.confirm();
    expect(mockDialogRef.close).toHaveBeenCalledWith('consume');
  });

  it('should close with open on markAsOpen immediately without waiting for timer', () => {
    component.markAsOpen();
    expect(mockDialogRef.close).toHaveBeenCalledWith('open');
  });

  it('should close with cancel on cancel', () => {
    component.cancel();
    expect(mockDialogRef.close).toHaveBeenCalledWith('cancel');
  });

  it('should auto-confirm and close with consume when countdown reaches zero', () => {
    vi.useFakeTimers();
    const mockRef = { close: vi.fn() };
    const customFixture = TestBed.createComponent(QuickConsumeConfirmModalComponent);
    const customComponent = customFixture.componentInstance;
    (customComponent as any).dialogRef = mockRef;
    (customComponent as any).totalSeconds = 2;

    customComponent.ngOnInit();
    expect(mockRef.close).not.toHaveBeenCalled();

    // Advance timer past totalSeconds
    vi.advanceTimersByTime(2100);
    expect(mockRef.close).toHaveBeenCalledWith('consume');
    customComponent.ngOnDestroy();
    vi.useRealTimers();
  });
});
