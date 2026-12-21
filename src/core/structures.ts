// GT5U layer masks in the order used by StructureLib (top down, front first).
// Steam machines use the layouts matching GTIdle material counts, including legacy variants.
export const patterns: Record<string, string[][]> = {
  steamGrinder: [["ccc","ccc","ccc"],["csc","c.c","ccc"],["ccc","ccc","ccc"]],
  steamSquasher: [["ccc","ccc","ccc","ccc"],["csc","c.c","c.c","ccc"],["ccc","ccc","ccc","ccc"]],
  steamSeparator: [[".ccc.","ccccc","ccccc","ccccc",".ccc."],[".....",".ccc.",".ccc.",".ccc.","....."],["..c..",".ccc.","ccccc",".ccc.","..c.."],[".csc.","ccccc","ccccc","ccccc",".ccc."],[".ccc.","ccccc","ccccc","ccccc",".ccc."]],
  steamPurifier: [[".........",".........",".cccccc..",".........","........."],[".........",".........",".c....c..",".........","........."],[".....ccc.","....c...c",".c..c.c.c","....c...c",".....ccc."],["....clllc","ccc.l...l","ccc.l.c.l","ccc.l...l","....clllc"],["....clllc","csc.l...l","ccc.l.c.l","ccc.l...l","....clllc"],["....ccccc","ccc.ccccc","ccc.ccccc","ccc.ccccc","....ccccc"]],
  steamPresser: [[".....",".....","..c..",".....","....."],[".....","..c..","ccccc","..c..","....."],[".....",".....","c.c.c",".....","....."],[".....",".....","c.c.c",".....","....."],[".....",".....","c...c",".....","....."],[".....",".csc.","cc.cc",".ccc.","....."],[".ccc.","ccccc","ccccc","ccccc",".ccc."]],
  steamFuser: [["ccc","ccc","ccc","ccc"],["csc","lPl","lPl","ccc"],["ccc","ccc","ccc","ccc"]],
  steamPump: [[".P.",".P.","PPP",".P."],[".P.","...","P.P",".P."],["csc","ccc","ccc","ccc"]],
  steamBlender: [[".......","...c...","...c...",".ccccc.","...c...","...c...","......."],["...c...","...c...",".......","cc.c.cc",".......","...c...","...c..."],["...c...",".......",".......","c..c..c",".......",".......","...c..."],[".ccccc.","c.....c","c.....c","c..c..c","c.....c","c.....c",".ccccc."],[".ccscc.","cc...cc","c.c.c.c","c..c..c","c.c.c.c","cc...cc",".ccccc."],[".ccccc.","ccccccc","ccccccc","ccccccc","ccccccc","ccccccc",".ccccc."]],
  vacuumFreezer: [['ccc','ccc','ccc'],['csc','c.c','ccc'],['ccc','ccc','ccc']],
  oilCracker: [['chchc','chchc','chchc'],['chshc','c...c','chchc'],['chchc','chchc','chchc']],
  distillationTower: [['cgc','ccc','ccc'], ...Array.from({length:10}, () => ['cgc','c.c','ccc']), ['fsi','cec','ocr']],
  smeltery: [['ccc','c.c','ccc'], ['csc','c.c','ccc'], ['.c.','ccc','.c.']],
  cleanroom: [['ccccc','clllc','clslc','clllc','ccccc'],...Array.from({length:2}, () => ['ccccc','c...c','c...c','c...c','ccccc']),Array(5).fill('ccccc')],
  collector: [['cc','cc'],['sc','cc']],
  autoFurnace: [['s']],
};
patterns.implosionCompressor = patterns.vacuumFreezer;
patterns.steamOven = patterns.collector;
for (const size of [3,4,5]) {
  const floor = () => Array.from({length:size}, () => 'c'.repeat(size));
  const shape = Array.from({length:4}, floor);
  shape[2][0] = 's' + 'c'.repeat(size-1);
  patterns[['forestry_farm_small','forestry_farm_medium','forestry_farm_large'][size-3]] = shape;
}
