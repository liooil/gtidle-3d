// GT5U layer masks in the order used by StructureLib (top down, front first).
// Steam machines use the layouts matching GTIdle material counts, including legacy variants.
export const patterns: Record<string, string[][]> = {
  steamGrinder: [['ccc','ccc','ccc'],['iso','c.H','ccc'],['ccc','ccc','ccc']],
  steamSquasher: [['ccc','ccc','ccc','ccc'],['iso','c.H','c.c','ccc'],['ccc','ccc','ccc','ccc']],
  steamSeparator: [
    ['.ccc.','ccccc','ccccc','ccccc','.ccc.'],
    ['.....','.ckc.','.kbk.','.ckc.','.....'],
    ['..c..','.cPc.','cPbPc','.cPc.','..c..'],
    ['.iso.','cckcc','ckbkc','cckcc','.ccc.'],
    ['.cHc.','ccccg','ccccc','ccccc','.ccc.'],
  ],
  steamPurifier: [
    ['.........','.........','.PPPPPP..','.........','.........'],
    ['.........','.........','.P....P..','.........','.........'],
    ['.....ccc.','....c...c','.P..c.P.c','....c...c','.....ccc.'],
    ['....clllc','ccc.l...l','ccc.l.P.l','ccc.l...l','....clllc'],
    ['....clllc','iso.l...l','ccc.l.P.l','ccc.l...l','....clllc'],
    ['....ccccc','cHc.ckkkc','ccf.ckckc','ccc.ckkkc','....ccccc'],
  ],
  steamPresser: [
    ['.....','.....','..P..','.....','.....'], ['.....','..c..','ccPcc','..c..','.....'],
    ...Array.from({length:2}, () => ['.....','.....','c.I.c','.....','.....']),
    ['.....','.....','c...c','.....','.....'], ['.....','.iso.','cc.cc','.ccc.','.....'],
    ['.cHc.','ccccc','ccccc','ccccc','.ccc.'],
  ],
  steamFuser: [['ccc','ccc','ccc','ccc'],['iso','lPl','lPl','cHc'],['ccc','ccc','ccc','ccc']],
  steamPump: [['.A.','.A.','AAA','.A.'],['.A.','...','A.A','.A.'],['Hsg','ccc','ccc','ccc']],
  steamBlender: [
    ['.......','...c...','...c...','.ccccc.','...c...','...c...','.......'],
    ['...c...','...c...','.......','cc.k.cc','.......','...c...','...c...'],
    ['...c...','.......','.......','c..P..c','.......','.......','...c...'],
    ['.ccccc.','c.....c','c.....c','c..P..c','c.....c','c.....c','.ccccc.'],
    ['.cisoc.','cI...Ic','c.I.I.c','c..k..c','c.I.I.c','cI...Ic','.ccccc.'],
    ['.fHcgc.','ccccccc','ccccccc','ccccccc','ccccccc','ccccccc','.ccccc.'],
  ],
  vacuumFreezer: [['ccc','ccc','ccc'],['iso','c.e','ccc'],['ccc','ccr','ccc']],
  implosionCompressor: [['ccc','cmc','ccc'],['iso','c.e','ccc'],['ccc','ccr','ccc']],
  oilCracker: [['chfhc','chchc','chchc'],['fhshg','c...c','chihc'],['ehchr','chchc','chchc']],
  distillationTower: [['cgc','ccc','ccc'], ...Array.from({length:10}, () => ['cgc','c.c','ccc']), ['fsi','cce','ocr']],
  // GTIdle's open Tinkers preset: nine floor blocks, twelve walls, no corners.
  smeltery: [['.dsu.','c...c','c...c','c...c','.ccc.'], ['.....','.ccc.','.ccc.','.ccc.','.....']],
  cleanroom: [
    ['ccccc','cVVVc','cVsVc','cVVVc','ccccc'],
    ['ccDcc','c...c','c...c','c...c','ccccc'],
    ['ceDrc','c...c','c...c','c...c','ccccc'], Array(5).fill('ccccc'),
  ],
  collector: [['cc','cc'],['sc','cc']],
  autoFurnace: [['s']],
};
patterns.steamOven = patterns.collector;
for (const size of [3,4,5]) {
  const floor = () => Array.from({length:size}, () => 'c'.repeat(size));
  const shape = Array.from({length:4}, floor);
  shape[2][0] = 'ksi' + 'c'.repeat(size-3);
  shape[2][1] = 'c'.repeat(size-1) + 'q';
  patterns[['forestry_farm_small','forestry_farm_medium','forestry_farm_large'][size-3]] = shape;
}
