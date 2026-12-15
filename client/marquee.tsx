import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Text, View, type TextStyle } from "react-native";

const SLACK = 2;

/** One line that ends in an ellipsis, and scrolls to its end while `hovered`. */
export function MarqueeText({ text, style, hovered }: { text: string; style: TextStyle; hovered: boolean }) {
  const [box, setBox] = useState(0);
  const [full, setFull] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const overflow = full - box;
  const scrolling = hovered && overflow > SLACK;

  useEffect(() => {
    x.stopAnimation();
    x.setValue(0);
    if (!scrolling) return;
    const run = Animated.timing(x, {
      toValue: -overflow,
      duration: Math.max(1200, overflow * 35),
      delay: 250,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    run.start();
    return () => run.stop();
  }, [scrolling, overflow, x]);

  const lineHeight = typeof style.lineHeight === "number" ? style.lineHeight : 16;
  return (
    <View
      style={{ flex: 1, height: lineHeight, overflow: "hidden" }}
      onLayout={(e) => setBox(e.nativeEvent.layout.width)}
    >
      <Text numberOfLines={1} style={[style, { opacity: scrolling ? 0 : 1 }]}>
        {text}
      </Text>
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: 4000,
          flexDirection: "row",
          opacity: scrolling ? 1 : 0,
          transform: [{ translateX: x }],
        }}
      >
        <Text
          numberOfLines={1}
          onLayout={(e) => setFull(e.nativeEvent.layout.width)}
          style={[style, { flexShrink: 0 }]}
        >
          {text}
        </Text>
      </Animated.View>
    </View>
  );
}
