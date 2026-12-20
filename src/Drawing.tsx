const times = (n: number, fn: (i: number) => React.ReactNode) => Array.from({ length: n }, (_, i) => fn(i))
export function Mark() {
  return (
    <span className="wordmark">
      <svg aria-hidden="true" width="34" height="36" viewBox="0 0 34 36" fill="currentColor">
        <path d="M1 9 17 0 33 9 26 13 17 8 8 13 24 22 17 26 1 17Z M33 12 33 27 17 36 1 27 8 23 17 28 26 23 10 14 17 10 26 15Z" />
      </svg>
      SiteLedger
    </span>
  )
}

function Tower({ x, y, w, h, floors }: { x: number; y: number; w: number; h: number; floors: number }) {
  return (
    <g transform={'translate(' + x + ' ' + y + ')'} stroke="#a4c6dd" strokeWidth=".86">
      {[-1, 1].map((d) => {
        const width = d === 1 ? w : w * 0.61,
          cols = d === 1 ? 6 : 4
        return (
          <g key={d} transform={'matrix(' + d + ' -.22 0 1 0 0)'}>
            <path fill={d === 1 ? '#143657' : '#193e61'} d={'M0 0 V-' + h * floors + ' H' + width + 'V0Z'} />
            {times(floors, (i) => (
              <g key={i} transform={'translate(0 ' + -h * (i + 1) + ')'}>
                {times(cols, (j) => (
                  <g key={j} transform={'translate(' + (width * j) / cols + ' 0)'}>
                    <path d={'M0 0v' + h + 'h5V0M3 0v' + h} fill="#275174" />
                    {i < floors - 2 ? (
                      <path
                        fill="#0e2b4b"
                        d={'M7 5v' + (h - 11) + 'h' + (width / cols - 9) + 'V5Z m7 0v' + (h - 11)}
                      />
                    ) : (
                      <path
                        strokeWidth=".55"
                        d={'M6 ' + (h - 1) + 'v-10h' + (width / cols - 6) + 'm-2 10V4'}
                      />
                    )}
                  </g>
                ))}
                <path fill="#2b5270" d={'M-3 -2H' + (width + 3) + 'v5H-3Z'} />
                <path strokeWidth=".48" d={'M0 0h' + width + ' M0 6h' + width} />
              </g>
            ))}
            {times(cols + 1, (j) => (
              <path
                key={j}
                transform={'translate(' + (width * j) / cols + ' ' + -h * floors + ')'}
                d="M0 -2v-27h4V-2m-2 0v-35m-3 17h6m-6 4h6m-6 4h6"
                strokeWidth=".9"
                fill="none"
              />
            ))}
            <path d={'M0 0v-' + h * floors + ' M' + width + ' 0v-' + h * floors} strokeWidth="2" />
          </g>
        )
      })}
    </g>
  )
}
export function Drawing() {
  return (
    <svg className="drawing" viewBox="0 0 760 516" fill="none" aria-hidden="true">
      <defs>
        <pattern id="mesh" patternUnits="userSpaceOnUse" width="34" height="34">
          <path d="M34 0H0V34" stroke="#85a9c8" opacity=".23" />
        </pattern>
      </defs>
      <rect width="760" height="516" fill="url(#mesh)" />
      <g stroke="#6892b6" opacity=".62" strokeWidth=".75">
        {times(25, (i) => {
          const h = 50 + ((i * 47) % 115)
          return (
            <g key={i} transform={'translate(' + i * 33 + ' ' + (475 - h) + ')'}>
              <path d={'M0 ' + h + 'V0h24v' + h + ' M6 0v-6h12v6 M12 -6v-16'} />
              {times(Math.floor(h / 9), (j) => (
                <path key={j} d={'M3 ' + (5 + j * 9) + 'h18'} />
              ))}
            </g>
          )
        })}
        <path strokeDasharray="5 6" d="M44 80H745 M77 127H730 M449 4V505 M160 110V516 M0 297H760" />
        <path d="M42 195H360 M68 185V470 M61 201l14-14M61 457l14-14M42 450h360M464 45v446M423 22h66M30 471h700" />
        <circle cx="68" cy="195" r="6" />
        <circle cx="464" cy="80" r="6" />
      </g>
      <g stroke="#ffbd48" strokeWidth="1.5" strokeLinejoin="round">
        <path d="M443 468V85l10-63 10 63v383M446 80h15M453 22l-5 58m5-58 6 58M453 22 185 80m268-58L317 80m136-58 124 58" />
        {times(18, (i) => (
          <g key={i} transform={'translate(443 ' + (87 + i * 22) + ')'}>
            <path d="M0 0h20L0 22h20ZM3 0v22m14 0V0" />
          </g>
        ))}
        <path
          fill="#193452"
          d="M97 92 122 79H596v14H125ZM435 76h34v21h-34zM462 95h19v18h-19zM562 95h26v26h-26Z"
        />
        {times(31, (i) => (
          <path key={i} transform={'translate(' + (126 + i * 15) + ' 79)'} d="M0 0l7.5 14L15 0" />
        ))}
        <path fill="#ffbd48" d="M433 91h39v7h-39zM209 94h24v4h-24zM552 87h46v9h-46zM469 98h9v7h-9z" />
        <path d="M219 98v63l3 6 3-6V98m-3 69v7c-9 5 6 9 4 2M222 180l-33 30m33-30 33 30" />
        <path d="M179 211h86v5h-86zm2 8h82m-82 3h82" strokeWidth="2" />
      </g>
      <Tower x={322} y={527} w={197} h={30} floors={7} />
      <Tower x={142} y={545} w={202} h={31} floors={6} />
      <Tower x={598} y={550} w={177} h={31} floors={10} />
      <g stroke="#a4c6dd" opacity=".55">
        <path d="M12 254h739M399 214v302M15 494h730" strokeDasharray="8 5" />
        <path d="M24 254h54m-27-27v54M676 143h44m-22-22v44" />
        <circle cx="51" cy="254" r="12" />
      </g>
    </svg>
  )
}
