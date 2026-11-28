//the 墨 hanko next to the wordmark: noise filters rough up the frame and glyph edges like a real stamp
export function BrandSeal() {
  return (
    <svg className="brand-hanko" viewBox="0 0 36 36" width="24" height="24" aria-hidden="true">
      <defs>
        <filter id="hanko-rough" x="-12%" y="-12%" width="124%" height="124%">
          <feTurbulence type="fractalNoise" baseFrequency="0.16" numOctaves="3" seed="7" result="noise" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="1.6"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
        <filter id="hanko-rough-text" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.18" numOctaves="2" seed="7" result="noise" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="0.7"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
        <mask id="hanko-cut">
          <rect width="36" height="36" fill="white" />
          {/*墨*/}
          <text
            x="18"
            y="19.2"
            textAnchor="middle"
            dominantBaseline="central"
            fill="black"
            stroke="black"
            strokeWidth="0.7"
            strokeLinejoin="round"
            paintOrder="stroke"
            fontFamily="'Noto Serif JP', 'Hiragino Mincho ProN', serif"
            fontSize="22.5"
            fontWeight="600"
            filter="url(#hanko-rough-text)"
          >
            墨
          </text>
          {/*paper-grain ink texture and stuff*/}
          <g fill="black" filter="url(#hanko-rough)">
            <ellipse cx="5.2" cy="6.8" rx="1.3" ry="0.7" opacity="0.65" />
            <ellipse cx="30.8" cy="11.5" rx="0.9" ry="1.6" opacity="0.55" />
            <ellipse cx="28.5" cy="30.2" rx="1.7" ry="0.8" opacity="0.6" />
            <ellipse cx="9.4" cy="31.4" rx="1.4" ry="0.6" opacity="0.5" />
            <circle cx="24.2" cy="5.1" r="0.85" opacity="0.55" />
            <circle cx="6.8" cy="22.6" r="0.9" opacity="0.45" />
            <circle cx="31.2" cy="23.4" r="0.75" opacity="0.5" />
            <ellipse cx="14.5" cy="4.4" rx="1.5" ry="0.55" opacity="0.4" />
          </g>
        </mask>
      </defs>
      <rect
        x="2.5"
        y="2.5"
        width="31"
        height="31"
        rx="5.5"
        fill="currentColor"
        filter="url(#hanko-rough)"
        mask="url(#hanko-cut)"
      />
    </svg>
  );
}
