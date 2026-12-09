import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { DietPlan } from './diet-plan.entity.js';
import { FoodType } from './food-type.entity.js';
import { Household } from './household.entity.js';
import { User } from './user.entity.js';

export type DietRulePeriod = 'day' | 'week' | 'month';

@Entity({ name: 'diet_plan_rules' })
@Index(['householdId', 'userId'])
@Index(['dietPlanId'])
export class DietPlanRule {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar' })
  householdId!: string;

  @ManyToOne(() => Household, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'householdId' })
  household?: Household;

  @Column({ type: 'varchar' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: User;

  @Column({ type: 'varchar' })
  dietPlanId!: string;

  @ManyToOne(() => DietPlan, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'dietPlanId' })
  dietPlan?: DietPlan;

  @Column({ type: 'varchar' })
  foodTypeId!: string;

  @ManyToOne(() => FoodType, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'foodTypeId' })
  foodType?: FoodType;

  @Column({ type: 'varchar', length: 16 })
  period!: DietRulePeriod;

  @Column({ type: 'integer', nullable: true })
  minCount!: number | null;

  @Column({ type: 'integer', nullable: true })
  maxCount!: number | null;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  @Column({ type: 'integer', default: 0 })
  sortOrder!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
