import { openDatabase } from '../db/database';
import { SqlExpenseViewRepository } from '../repositories/expense-view.repository';

/** Repository SQL branche sur une base pg-mem neuve : chaque test part d'une base vide. */
export async function memoryRepository() {
  return new SqlExpenseViewRepository(await openDatabase());
}
