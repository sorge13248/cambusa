import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Household } from './household.entity.js';
import { Product } from './product.entity.js';

export type StockHistoryAction = 'purchase' | 'consume' | 'open' | 'move';

export interface StockHistoryDetails {
  amount?: number;
  unitName?: string | null;
  fromLocationId?: string | null;
  fromLocationName?: string | null;
  toLocationId?: string | null;
  toLocationName?: string | null;
  isSpoiled?: boolean;
  bestBeforeDate?: string | null;
  price?: number | null;
  note?: string | null;
}

@Entity({ name: 'stock_history' })
@Index(['householdId'])
@Index(['householdId', 'productId', 'occurredAt'])
export class StockHistory {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar' })
  householdId!: string;

  @ManyToOne(() => Household, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'householdId' })
  household?: Household;

  @Column({ type: 'varchar' })
  productId!: string;

  @ManyToOne(() => Product, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'productId' })
  product?: Product;

  @Column({ type: 'varchar', nullable: true })
  stockItemId!: string | null;

  @Column({ type: 'varchar', nullable: true })
  userId!: string | null;

  @Column({ type: 'varchar', length: 32 })
  action!: StockHistoryAction;

  @Column({ type: 'simple-json', default: '{}' })
  details!: StockHistoryDetails;

  @Column({ type: 'varchar' })
  occurredAt!: string;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
