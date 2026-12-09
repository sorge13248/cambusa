import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { Household } from './household.entity.js';
import { Product } from './product.entity.js';

/**
 * Relational mapping between products and physical picture files stored on disk.
 * Decouples image file lifecycle from individual products so multiple products
 * (e.g., duplicates) can safely reference a single filesystem copy.
 */
@Entity({ name: 'product_pictures' })
@Unique(['productId', 'fileName'])
@Index(['householdId'])
@Index(['householdId', 'productId'])
@Index(['fileName'])
export class ProductPicture {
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

  @Column({ type: 'varchar' })
  fileName!: string;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
