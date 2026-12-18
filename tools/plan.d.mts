export function doc(name:string):string;
export function parsePlan(raw?:string):Array<{id:string,action:string,result:string,status:string,evidence:string,stage:string,line:string}>;
export const stages:string[];
export const statusNames:string[];
