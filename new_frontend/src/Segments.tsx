import { Fragment } from 'react'

// Keep separators as text so copying a wrapped path or model ID preserves every character.
export function Segments({ text }: { text: string }) {
  return text.split(/(?<=[/\\])/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ))
}
