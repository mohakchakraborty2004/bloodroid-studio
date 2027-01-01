const strokes = {
  git:'M6 3a2 2 0 1 1 0 4 2 2 0 1 1 0-4M6 7v10m0 0a2 2 0 1 1 0 4 2 2 0 1 1 0-4m0 0c0-6 12-2 12-10m0 0a2 2 0 1 1 0-4 2 2 0 1 1 0 4',
  terminal:'M4 6l6 6-6 6m9 0h7',
  setup:'M4 6h5m5 0h6M4 18h9m5 0h2M4 12h1m5 0h10M14 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M10 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  down:'M6 9l6 6 6-6', up:'M6 15l6-6 6 6', right:'M9 6l6 6-6 6',
  bolt:'M14 2 4 14h7l-1 8 10-12h-7z',
  autoApply:'M20 10a8 8 0 1 0 0 5M20 4v6h-6M13 7l-4 6h3l-1 4 4-6h-3z',
  plus:'M12 5v14M5 12h14', x:'M6 6l12 12M18 6 6 18',
  folder:'M3 19V5h7l3 3h8v11z',
  file:'M5 3h9l5 5v13H5zM14 3v5h5M8 13h8M8 17h6',
  save:'M4 3h13l4 4v14H3V3zM7 3v6h9V3M7 21v-8h10v8',
  layers:'M12 3 2 8l10 5 10-5zM2 13l10 5 10-5',
  hammer:'M3 19 13 9l2 2L5 21zM9 5l3-3 9 9-3 3z',
  phone:'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2M10 18h4',
  play:'M6 4v16l14-8z',stop:'M5 5h14v14H5Z',
  pause:'M8 5v14M16 5v14',
  stepOver:'M4 13a8 8 0 0 1 15-3M20 5v6h-6M12 17a2 2 0 1 1 0 4 2 2 0 1 1 0-4',
  stepInto:'M12 3v10m-4-4 4 4 4-4M12 17a2 2 0 1 1 0 4 2 2 0 1 1 0-4',
  stepOut:'M12 13V3m-4 4 4-4 4 4M12 17a2 2 0 1 1 0 4 2 2 0 1 1 0-4',
  bug:'M7 8h10v7a5 5 0 0 1-10 0ZM9 8V6a3 3 0 0 1 6 0v2M3 7l4 4m10 0 4-4M3 14h4m10 0h4M3 21l4-4m10 0 4 4M12 13v6',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  symbols:'M4 3h6v6H4zM7 9v9h6m0-3h7v6h-7zM14 7h6m-3-3v6',
  preview:'M2 4h20v16H2ZM12 4v16M5 9h4m-4 4h3m7-5h4v8h-4z',
  refresh:'M20 10a8 8 0 1 0 0 5M20 4v6h-6',
  error:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v6m0 4v-.5',
  flask:'M9 3h6M10 3v7L4 20h16l-6-10V3M7 15h10',
  log:'M4 5h16M4 10h11M4 15h16M4 20h10',
  pulse:'M2 12h5l4-9 4 18 3-9h4'
}
export function icon(name){
  const el=document.createElement('i')
  el.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="'+(name==='play'?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="'+strokes[name]+'"/></svg>'
  return el
}
for(const item of document.querySelectorAll('[data-i]')) item.replaceWith(icon(item.dataset.i))
