interface EditorialWaveformProps {
  levels: number[];
  state: 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'interrupted' | 'ended';
}

export function EditorialWaveform({ levels, state }: EditorialWaveformProps) {
  const barWidth = 3;
  const gap = 5;
  const height = 84;
  const totalWidth = levels.length * (barWidth + gap) - gap;

  const strokeColor =
    state === 'speaking'
      ? '#A34B3D'
      : state === 'listening'
        ? '#24221F'
        : state === 'thinking'
          ? '#D7C7B5'
          : '#9A9A8A';

  return (
    <div className="flex w-full items-center justify-center py-4">
      <svg
        viewBox={`0 0 ${totalWidth} ${height}`}
        className="h-24 w-full max-w-xl overflow-visible"
        role="img"
        aria-label="Live voice waveform"
      >
        <line
          x1={0}
          y1={height / 2}
          x2={totalWidth}
          y2={height / 2}
          stroke="#D7C7B5"
          strokeWidth={1}
        />
        {levels.map((level, idx) => {
          const barHeight = Math.max(4, Math.round(level * (height - 10)));
          const x = idx * (barWidth + gap);
          const y = (height - barHeight) / 2;
          return (
            <rect
              key={idx}
              x={x}
              y={y}
              width={barWidth}
              height={barHeight}
              rx={1}
              fill={strokeColor}
              className="transition-[height,y,fill] duration-100 ease-out"
            />
          );
        })}
      </svg>
    </div>
  );
}
