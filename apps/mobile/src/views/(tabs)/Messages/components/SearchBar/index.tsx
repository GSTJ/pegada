import * as React from "react";

import { useTranslation } from "react-i18next";
import Svg, { Path } from "react-native-svg";
import { useUnistyles } from "react-native-unistyles";

import { Container, SearchFieldContainer, TextField } from "./styles";

/** The outline magnifier, in the field's placeholder ink. */
const SearchIcon = ({ color }: { color: string }) => (
  <Svg width={16} height={16} viewBox="0 0 256 256">
    <Path
      fill={color}
      d="M229.66,229.66a8,8,0,0,1-11.32,0l-50.06-50.07a88,88,0,1,1,11.32-11.31l50.06,50.06A8,8,0,0,1,229.66,229.66ZM112,184a72,72,0,1,0-72-72A72.08,72.08,0,0,0,112,184Z"
    />
  </Svg>
);

export const SearchBar: React.FC<React.ComponentProps<typeof TextField>> = (
  props,
) => {
  const { t } = useTranslation();
  const { theme } = useUnistyles();

  return (
    <Container edges={["top"]}>
      <SearchFieldContainer>
        <SearchIcon color={theme.colors.placeholder} />

        <TextField
          autoCorrect={false}
          autoCapitalize="none"
          placeholder={t("messages.search")}
          autoComplete="off"
          {...props}
        />
      </SearchFieldContainer>
    </Container>
  );
};
