export const albumStyle = `
.gt3d-shell .ma-album:not([hidden]) {
  position: absolute;
  inset: 0;
  z-index: 100021;
  overflow: hidden;
  cursor: pointer;
  touch-action: none;
  background: #091827;
  outline: none;
}
.ma-album canvas {
  transform-origin: 0 0;
  display: block;
  width: 100%;
  height: 100%;
}
`;
