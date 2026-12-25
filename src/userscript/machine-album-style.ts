export const albumStyle = `
.gt3d-shell .ma-album:not([hidden]) {
  position: absolute;
  inset: 0;
  z-index: 100021;
  display: grid;
  grid-template: auto minmax(0, 1fr) / minmax(0, 1fr);
  background: #091725;
  color: #edf5ff;
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
}
.ma-album header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 14px;
  background: #142536;
}
.ma-album header span { flex: 1; color: #bdd1e3; text-align: center; font-size: 13px; }
.ma-album canvas {
  display: block;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  object-fit: contain;
  pointer-events: none;
}
@media (max-width: 600px), (max-height: 500px) {
  .ma-album header { padding: 4px 8px; gap: 6px; font-size: 13px; }
  .ma-album header span { font-size: 11px; }
}
`;
