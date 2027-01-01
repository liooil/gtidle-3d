// A bridge row can connect multiple prior families. Preserve the earliest
// representative and order, without turning display-only IDs into inventory.
export function mergeRoster(rows){
  const groups=[];
  for(const row of rows){
    const keys=new Set([row.id,...row.members]);
    if(row.series)keys.add(row.series);
    const matches=groups.filter(g=>[...keys].some(k=>g.keys.has(k)));
    if(!matches.length){
      groups.push({row:{...row,members:[...new Set(row.members)]},keys});
      continue;
    }
    const [first,...rest]=matches;
    for(const g of [...rest,{row,keys}]){
      for(const k of g.keys)first.keys.add(k);
      first.row.members=[...new Set([...first.row.members,...g.row.members])];
      if(g.row.search)first.row.search+=' '+g.row.search;
    }
    for(const g of rest)groups.splice(groups.indexOf(g),1);
  }
  return groups.map(g=>g.row);
}
