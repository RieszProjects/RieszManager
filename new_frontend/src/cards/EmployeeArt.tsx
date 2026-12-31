// Each grid unit is two CSS pixels at the default size. Use filled steps for crisp edges.
export function BrassClip() {
  return (
    <svg
      className="id-clip"
      aria-hidden="true"
      width="72"
      height="28"
      viewBox="0 0 36 14"
      shapeRendering="crispEdges"
    >
      <path fill="#644626" d="M6 0h24v4h3v2h2v6H1V6h2V4h3z" />
      <path fill="#a86b31" d="M7 0h22v5H7zM2 7h32v4H2z" />
      <path fill="#efba62" d="M8 0h20v4H8zM4 5h28v2h1v3H3V7h1z" />
      <path fill="#ffe5a0" d="M9 0h4v4H9zm6 0h1v4h-1zm9 0h2v4h-2zM4 5h28v1H4zM3 7h1v3H3z" />
      <path fill="#80502d" d="M6 7h2v2H6zm22 0h2v2h-2zM15 7h6v2h-6z" />
      <path fill="#fff3c9" d="M6 7h1v1H6zm22 0h1v1h-1zM16 7h4v1h-4z" />
      <path fill="#683823" opacity=".2" d="M2 12h33v1H2zM4 13h29v1H4z" />
    </svg>
  )
}

export function WindowPane() {
  return (
    <svg aria-hidden="true" viewBox="0 0 36 36" shapeRendering="crispEdges">
      <path fill="#ffdb91" d="M0 0h36v28H0z" />
      <path fill="#ffecae" d="M0 14h5v-3h3V8h2V5h3V3h6v2h8v4h3v4h6v15H0z" />
      <path fill="#fffad9" d="M0 20h6v-2h6v-3h11v2h7v-3h6v14H0zM5 4h2v2h2v2H7v2H5V8H3V6h2zM30 4h1v1h-1z" />
      <path fill="#cd9862" d="M0 11h36v2H0zM10 0h2v27h-2zm14 0h2v27h-2z" />
      <path fill="#fff1ba" d="M0 11h36v1H0zM10 0h1v26h-1zm14 0h1v26h-1z" />
      <path fill="#8fad76" d="M0 19h3v2h2v3h2v-2h3v6H0zm26 5h3v-3h3v-3h4v10H26z" />
      <path fill="#557a51" d="M0 23h3v2h2v3H0zm30 5v-3h2v-2h2v-2h2v7z" />
      <path fill="#dca660" d="M0 27h36v9H0z" />
      <path fill="#ffe2a0" d="M0 27h36v1H0zM0 31h36v5H0z" />
      <path fill="#ab7040" d="M0 29h36v1H0zM9 33h18v1H9z" />
    </svg>
  )
}

export function Pencil() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 9 9" shapeRendering="crispEdges">
      <path fill="#70432a" d="M5 0h2v1h1v1h1v2H8v1H7v1H6v1H5v1H4v1H0V5h1V4h1V3h1V2h1V1h1z" />
      <path fill="#ffc052" d="M1 5h1V4h1V3h1V2h1v1h1v1h1v1H6v1H5v1H3V6H1z" />
      <path fill="#ffebac" d="M1 6h2v2H1zM3 4h1v1H3zm1-1h1v1H4z" />
      <path fill="#f5967e" d="M5 1h2v1h1v2H7V3H6V2H5z" />
    </svg>
  )
}

export function Monitor() {
  return (
    <svg aria-hidden="true" width="30" height="26" viewBox="0 0 15 13" shapeRendering="crispEdges">
      <path fill="#172f2c" d="M1 0h13v1h1v9h-1v1h-4v1h2v1H3v-1h2v-1H1v-1H0V1h1z" />
      <path fill="#ffe7a3" d="M1 1h13v9H1zM6 11h3v1H6zM4 12h7v1H4z" />
      <path fill="#c79455" d="M1 9h13v1H1zM13 2h1v7h-1z" />
      <path fill="#23544c" d="M2 2h11v6H2z" />
      <path fill="#abf5bb" d="M4 4h1v2H4zm6 0h1v2h-1zM6 6h3v1H6zM11 9h2v1h-2z" />
    </svg>
  )
}
