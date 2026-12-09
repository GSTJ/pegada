import type { SvgProps } from "react-native-svg";

import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";

const SvgComponent = ({
  colorStopOne,
  colorStopTwo,
  ...props
}: SvgProps & {
  colorStopOne?: string;
  colorStopTwo?: string;
}) => (
  <Svg {...props} viewBox="0 0 32 32" fill="none">
    <Path
      fill="url(#a)"
      d="M16 28.6a1.7 1.7 0 0 1-1.1-.4C9.1 23.4 3 18.3 3 12c0-4.1 3.1-7 6.8-7 2.4 0 4.6 1.2 6.2 3.3C17.600 6.200 19.800 5 22.200 5 25.900 5 29 7.900 29 12c0 6.300-6.100 11.400-11.900 16.200-.3.300-.7.400-1.100.4Z"
    />
    <Defs>
      <LinearGradient
        id="a"
        x1={16}
        x2={16}
        y1={5}
        y2={28.6}
        gradientUnits="userSpaceOnUse"
      >
        <Stop stopColor={colorStopOne} />
        <Stop offset={1} stopColor={colorStopTwo} />
      </LinearGradient>
    </Defs>
  </Svg>
);
export default SvgComponent;
