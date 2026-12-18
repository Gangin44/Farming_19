import 'server-only';
import type {Action,Actor} from '@/lib/contracts';
import type {AccountService} from './account-service';

export interface Store {
  catalog:import('./catalog/service').Catalog;
  account:AccountService;
  me:Actor;
  rpc?(name:string,args?:Record<string,unknown>):Promise<unknown>;
  record(id:string,goal?:string):Promise<unknown>;
  shared(id:string,match:string):Promise<unknown>;
  match(id:string):Promise<unknown>;
  transition(id:string,action:Action):Promise<unknown>;
  close?():void;
}
