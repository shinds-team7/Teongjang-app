import { Image } from "react-native";

export function CoinIcon({ size = 16 }: { size?: number }) {
  return <Image source={require("../../assets/coin.png")} accessible={false}
    style={{ width: size, height: size, alignSelf: "center" }} />;
}
