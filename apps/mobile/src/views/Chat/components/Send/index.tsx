import { useState } from "react";

import { PostHogMaskView } from "posthog-react-native";
import { useTranslation } from "react-i18next";

import { hasLiquidGlass, LiquidGlass } from "@/components/liquid-glass";
import { useKeyboardAwareSafeAreaInsets } from "@/hooks/use-keyboard-aware-safe-area-insets";

import { useSendMessage } from "../../hooks/use-send-message";
import { Container, Input, ScrollEdge, styles } from "./styles";

export const SEND_HEIGHT = 65;

const Send = () => {
  const { t } = useTranslation();
  const [message, setMessage] = useState("");
  const sendMessage = useSendMessage();

  const insets = useKeyboardAwareSafeAreaInsets();

  const handleSubmit = () => {
    if (!message.trim()) return;

    void sendMessage(message);
    setMessage("");
  };

  const frame = {
    height: SEND_HEIGHT + insets.bottom,
    paddingBottom: insets.bottom,
  };

  const input = (
    <Input
      testID="chat-input"
      value={message}
      onChangeText={setMessage}
      onSubmitEditing={handleSubmit}
      returnKeyType="send"
      autoCapitalize="none"
      enablesReturnKeyAutomatically
      blurOnSubmit={false}
      placeholder={t("send.placeholder")}
      style={[styles.input, hasLiquidGlass && styles.glassInput]}
    />
  );

  // iOS 26: the field itself is the glass, floating over the thread, and a
  // short fade under it stands in for the bar, so messages passing behind
  // the home indicator don't fight the field.
  if (hasLiquidGlass) {
    return (
      <ScrollEdge style={[styles.container, styles.glassContainer, frame]}>
        <PostHogMaskView>
          <LiquidGlass style={styles.glassField}>{input}</LiquidGlass>
        </PostHogMaskView>
      </ScrollEdge>
    );
  }

  return (
    <Container style={[styles.container, frame]}>
      <PostHogMaskView>{input}</PostHogMaskView>
    </Container>
  );
};

export default Send;
