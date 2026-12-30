//! The files of the Moonshine models, as published by Moonshine AI (MIT) in
//! one revision of their repository. In each model the files are in the order
//! of [`FILES`].

use crate::modelfile::ModelFile;

#[cfg(test)]
pub(super) const FILES: [&str; 8] = [
    "frontend.model.ort",
    "frontend.weights.ort",
    "encoder.ort",
    "adapter.ort",
    "cross_kv.ort",
    "decoder_kv.ort",
    "streaming_config.json",
    "tokenizer.bin",
];

macro_rules! model {
    ($name:literal, $($file:literal $bytes:literal $sha256:literal),+ $(,)?) => {
        [$(ModelFile {
            url: concat!(
                "https://huggingface.co/moonshine-ai/moonshine-voice-assets/resolve/",
                "e318117203f245fda2ca0142db6b8c057d86671c/model/",
                $name,
                "/quantized_26_11_07/",
                $file
            ),
            bytes: $bytes,
            sha256: $sha256,
        }),+]
    };
}

pub(super) static TINY_DE: [ModelFile; 8] = model![
    "tiny-streaming-de",
    "frontend.model.ort" 23_176
        "4445bb4c2f41b0dd993999e06dc9367a0dde0d42a2e777116e7d93be102dc43d",
    "frontend.weights.ort" 2_093_280
        "233fda61d583403bbf13ea71b6ba2335fdf57eac71be85a97dcbb90a6c2f4186",
    "encoder.ort" 7_674_856
        "8e3b10d69f53e37eded238ceee7c8eaecd83e1c3741133cba7497c2413ea3eb9",
    "adapter.ort" 1_318_472
        "23b91142a35cfbc533a7f03ad8387d0b6d32856b465c6fe7a14ede44a254a345",
    "cross_kv.ort" 1_288_120
        "25e6d9d4f16569c2ede7e23a381fe7c60cc4b0f141adc88580557d4530634f17",
    "decoder_kv.ort" 19_717_336
        "768b1464074fc4fb7327e8b863fc13dcd12cb7bbe8d8e9428fa7292f7fd9ca6e",
    "streaming_config.json" 509
        "d31afd7c2dd5ee9ae3fa232312c5b42cb3e4fe1c6e9c53d885f2bea63023790a",
    "tokenizer.bin" 103_319
        "5725ad3771a1339802f8cebeda0fa8f7723f5282b1ee726c2544774d7399b9a7",
];
pub(super) static TINY_EN: [ModelFile; 8] = model![
    "tiny-streaming-en",
    "frontend.model.ort" 23_392
        "5662679f0e5758646d8eade3bc4b5d9ebda875feb6e696c0cc5f1a08fea2219e",
    "frontend.weights.ort" 2_093_416
        "55c91d7efab9f7506d7d753131cba72145ff016be3447319fe414a31e13f25b4",
    "encoder.ort" 7_674_856
        "1d54417bdab3942b3faf953efaa9119443b95d9805129501541bc4c0580f3bca",
    "adapter.ort" 1_319_616
        "c5f9f7cc98c27a965d8e200816f7e5c07b892712bb30cf07444bbde4ffd38199",
    "cross_kv.ort" 1_287_504
        "5f68900da4ea20f40fbe67bbec36399f0d47faedbd7198b29abd9dc5f472ef9f",
    "decoder_kv.ort" 32_748_720
        "6564f2c9a19de44195a53e336e07d05108f14babab57105d623bb68b79572d75",
    "streaming_config.json" 509
        "74fe5ddebd63b17caf59e8a3b18c17547ff7bce1642050edbb1c3962674f8950",
    "tokenizer.bin" 249_974
        "6884b35fd6377d4c4d32336a0bc152f36b64d1e45b6503683cdc238250a8472d",
];
pub(super) static TINY_ES: [ModelFile; 8] = model![
    "tiny-streaming-es",
    "frontend.model.ort" 23_176
        "9d19434b861de0c1d2aff52556911ae565cf3212ebe6d7f797c76c5c5066c2fc",
    "frontend.weights.ort" 2_093_280
        "5e4d5471cd5d984d4b94a603d861539ebf1dc72de11b0cf13f38316725d5ce48",
    "encoder.ort" 7_674_856
        "58abb4ffff5161f2cc17535edd3d6e46679d37f1d0907068df9a5fca0e93ff97",
    "adapter.ort" 1_318_472
        "2efd97cd2ee7d89578dd1d429a849be9fe37ac81dd9c4e1d31c8a2e7f85d43e6",
    "cross_kv.ort" 1_288_120
        "9e268b1b3bb0f9ff79bca6e76055d41298de0a5ba52505ee04907a2642efa3ae",
    "decoder_kv.ort" 19_717_336
        "7adf56b982df98e385d71823b9a40cf9296ae3a746efcf03f3d7bb4604032db0",
    "streaming_config.json" 509
        "d31afd7c2dd5ee9ae3fa232312c5b42cb3e4fe1c6e9c53d885f2bea63023790a",
    "tokenizer.bin" 102_888
        "5fbb7d4314dcb18e03c5f975609e4a4cd572b22b01d2b2accb1b3e6830696f36",
];
pub(super) static TINY_JA: [ModelFile; 8] = model![
    "tiny-streaming-ja",
    "frontend.model.ort" 27_608
        "c6fdee4c81d421617b9571e43cf952dc1e7e4f45d0cb1dbf13104ee8af4ffd45",
    "frontend.weights.ort" 2_093_288
        "673a7177f030da9ce948daa1af44ec5425b6f0825348aacb80f6a01c18e42a07",
    "encoder.ort" 7_674_856
        "5a5236ce22421f0e80173b8469c5c773c9f8b8765844c37257e5a2083ea08305",
    "adapter.ort" 1_318_472
        "25f302e6203028e487d1b1f93db6fe5baf587373498062190160de70e0c4ae58",
    "cross_kv.ort" 1_288_120
        "170ee70aeb3c82fd067193add0d1a8619cd16d4de80a5e0239dac12d956e8575",
    "decoder_kv.ort" 19_717_336
        "ccc047610727f9fe039212a0b2370a7f970e80776376a229181a76998ff5af20",
    "streaming_config.json" 509
        "d31afd7c2dd5ee9ae3fa232312c5b42cb3e4fe1c6e9c53d885f2bea63023790a",
    "tokenizer.bin" 101_836
        "9f2599f20c3a9b03d79dbe122e443647c6589ce8e5c73e65e5c5d6f73485d5de",
];
pub(super) static TINY_ZH: [ModelFile; 8] = model![
    "tiny-streaming-zh",
    "frontend.model.ort" 27_608
        "d27a9c994b43fa6568121f502e8b99d511ffd0425d4090ffddcc82c9a5667971",
    "frontend.weights.ort" 2_090_728
        "ac56e8ee7780e1f254ee26f2d9c9a3b3c6cfd2f6822cb3944924ae321f86dc50",
    "encoder.ort" 7_674_856
        "0dbb59314c6009aaa65a183933cb2178b88b814c77973b7275d9070ded3a1dbd",
    "adapter.ort" 1_318_472
        "84d1bed88310f5b6dd452203bcaffb765f017a7d06da8d84a898235ef5c90e12",
    "cross_kv.ort" 1_288_120
        "22c2261f3120b766a91deceb4f32ca0bef0a8f2b181509ad0dc9fe6adbd0c23a",
    "decoder_kv.ort" 19_717_336
        "5caf9e4e9eaa39b93122338bfbad2917630afc51293f6229b935ae7df28bed33",
    "streaming_config.json" 509
        "d31afd7c2dd5ee9ae3fa232312c5b42cb3e4fe1c6e9c53d885f2bea63023790a",
    "tokenizer.bin" 74_587
        "f172da002a818b9968d5c7a995cc7c51acf2168331ab5f914b5b0860ceab8236",
];
pub(super) static SMALL_DE: [ModelFile; 8] = model![
    "small-streaming-de",
    "frontend.model.ort" 26_776
        "a93453223d93aa41d21691568cde3a01125fe00710a5f7004a825e1a322d3025",
    "frontend.weights.ort" 7_769_280
        "8b417e2e0ee762e34d7163d24383823bb8bd1d037fb6966c32b3f86a3de4961f",
    "encoder.ort" 44_144_096
        "1aafdbef7cd56bb019d9d744654a3c21265e7442b0369d47528542b535829597",
    "adapter.ort" 2_869_296
        "be438a3eb12ba3697a9e474d20f899e52d8e27b43a6fc4c4c809d2a099646744",
    "cross_kv.ort" 5_358_752
        "0c329cbf001bebbb9e34835e95676b9eb29e010405da46f65af511b8da16620e",
    "decoder_kv.ort" 61_314_512
        "7da8ac9a1da2a486158ccde88c756fd876bf7f11ef1c2ba14b80e8edcd30028c",
    "streaming_config.json" 512
        "12d16c7f5ea6734d197b79baf47914ea7e996d6fca8d303a19aca10d0617cecc",
    "tokenizer.bin" 103_319
        "5725ad3771a1339802f8cebeda0fa8f7723f5282b1ee726c2544774d7399b9a7",
];
pub(super) static SMALL_EN: [ModelFile; 8] = model![
    "small-streaming-en",
    "frontend.model.ort" 26_992
        "4a8d5ef7e99a5e3011dbf09ffac4176056587f2aec20f885d606b9f55fbed408",
    "frontend.weights.ort" 7_769_416
        "5379f3dfebe849c6cbacf84f0aa7441956f9572efe1720d44aa267e7dff93056",
    "encoder.ort" 44_144_096
        "3d8f4b778135111f5c7653a7cc258e5809ef9fa9124bc85c03598c251460d012",
    "adapter.ort" 2_870_320
        "100d4806a3ba19b739fa9ae5c952e4d5267983090eea4a085e08d3e0bfd6875b",
    "cross_kv.ort" 5_356_496
        "aa0ed033b7065ef744c36dce00228c708b43f2f2410e8ec782a960105c8595f7",
    "decoder_kv.ort" 82_043_616
        "e4fae3869851b861177b5e1619c77ec9262365b2747ec322298d11753e88b38d",
    "streaming_config.json" 512
        "26f02b6afb22d60871a5efd85c3d38e569cc0ddb6c5eb6e93d3260152ae8a47a",
    "tokenizer.bin" 249_974
        "6884b35fd6377d4c4d32336a0bc152f36b64d1e45b6503683cdc238250a8472d",
];
pub(super) static SMALL_ES: [ModelFile; 8] = model![
    "small-streaming-es",
    "frontend.model.ort" 26_776
        "69c76287f49db365aa278d4908ec450e69ca1b4bfb7e836159d963d623ee0c13",
    "frontend.weights.ort" 7_769_280
        "2f5a0eb5f3004c9447810d74274a352746319a32144e31d95ef410f425b84dda",
    "encoder.ort" 44_144_096
        "5fa525788d37493e1974f7293c49d54806bca2598de9fe140de3d05189e03045",
    "adapter.ort" 2_869_296
        "04b54114c8aab534222922640f7ca0882948ff9f6ed76777f6e184e55a8e8b15",
    "cross_kv.ort" 5_358_752
        "4bfd0a641d72ccdae22751f86bbb2e25ff70c1fba4f81213f2415a1accff9618",
    "decoder_kv.ort" 61_314_512
        "5b77c3d6baf801ef925a5bc54d7eb3db0c35ebbb86f8eaf5390d7f5bb42fef37",
    "streaming_config.json" 512
        "12d16c7f5ea6734d197b79baf47914ea7e996d6fca8d303a19aca10d0617cecc",
    "tokenizer.bin" 102_888
        "5fbb7d4314dcb18e03c5f975609e4a4cd572b22b01d2b2accb1b3e6830696f36",
];
pub(super) static SMALL_JA: [ModelFile; 8] = model![
    "small-streaming-ja",
    "frontend.model.ort" 31_208
        "de65092295f011a39ee569f03d073e3564d94252efd74ebde16d720bcc43e38b",
    "frontend.weights.ort" 7_769_288
        "4e89578a495a6c4dd5632e7acaf2fc38841e6831738c2702ef10f873125a14ec",
    "encoder.ort" 44_144_096
        "526b28674f97f6331712ed44bb0727ce95dc2e0e139f9e70c6f0b7c8aa9c41d5",
    "adapter.ort" 2_869_296
        "edcf20b9d0bc0a92bc0ddf37d8b96599de35a6cbee970368ed74c774b055e546",
    "cross_kv.ort" 5_358_752
        "fbd18ec7b9514391d7121f4d4abec1be05a60e94a0f174061428380bf772c3e7",
    "decoder_kv.ort" 61_314_512
        "1246d81eeb96df05d0163dcd48ce271a061b01aa3aea047239fbde22485248be",
    "streaming_config.json" 512
        "12d16c7f5ea6734d197b79baf47914ea7e996d6fca8d303a19aca10d0617cecc",
    "tokenizer.bin" 101_836
        "9f2599f20c3a9b03d79dbe122e443647c6589ce8e5c73e65e5c5d6f73485d5de",
];
