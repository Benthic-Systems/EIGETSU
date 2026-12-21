// SPDX-License-Identifier: GPL-3.0-only
// Oracle for BC7 decoding, captured from renderer.js at 5a9fd16 (a fresh WebGL
// context per decode) before the shared-context change. Each entry is a BC7
// mip (base64 blocks) and the RGBA8 readback the old path produced.
export default {
  generatedFrom: "renderer.js at 5a9fd16",
  cases: [
  {name:"4x4 zeros",width:4,height:4,compressed:"AAAAAAAAAAAAAAAAAAAAAA==",rgba:"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=="},
  {name:"4x4 ones",width:4,height:4,compressed:"/////////////////////w==",rgba:"/////////////////////////////////////////////////////////////////////////////////////w=="},
  {name:"4x4 alternating",width:4,height:4,compressed:"qqqqqqqqqqqqqqqqqqqqqg==",rgba:"qamp/6mpqf+rq6v/q6ur/6mpqf+pqan/q6ur/6mpqf+pqan/q6ur/6mpqf+pqan/q6ur/6urq/+pqan/qamp/w=="},
  {name:"4x4 seeded-1",width:4,height:4,compressed:"PF6BtAxexo4Eo0Bsl9Y8+w==",rgba:"e+fG/2Cpm/+anRn/mp0Z/2Cpm/9gqZv/pd4h/4QYCP8jacj/GCHv/49ZEP+anRn/I2nI/xgh7/+l3iH/j1kQ/w=="},
  {name:"4x4 seeded-2",width:4,height:4,compressed:"PHUwvbceNHiGsrQbkcl2cg==",rgba:"1u+l/5Kjj/+xRq3/b5B7/5ZJOf/ve2v/CAhj/0xUef9vkHv/7wDe/8RjU//ve2v/kqOP/0xUef/vAN7/MdZK/w=="},
  {name:"4x4 seeded-3",width:4,height:4,compressed:"PIzfx2Ldo2MIwSjKi72x6Q==",rgba:"ct5Y/zHWQv9vezn/qIRj//fvhP/374T/b3s5/6iEY/+1Yyn/wE1g/6iEY/85cxD/tWMp/7tYRP85cxD/qIRj/w=="},
  {name:"4x4 seeded-4",width:4,height:4,compressed:"PKSO0AycEU2Kz5x6hbHrYQ==",rgba:"lMbn/5TG5/+HhXX/iWKj/5TG5//Wzpz/h4V1/4SlSv8xSu//KU3Z/4SlSv+EpUr/MUrv/zFK7/+EpUr/jELO/w=="},
  {name:"8x8 mix",width:8,height:8,compressed:"PF6BtAxexo4Eo0Bsl9Y8+zx1ML23HjR4hrK0G5HJdnI8jN/HYt2jYwjBKMqLvbHpPKSO0AycEU2Kz5x6hbHrYQ==",rgba:"e+fG/2Cpm/+anRn/mp0Z/9bvpf+So4//sUat/2+Qe/9gqZv/YKmb/6XeIf+EGAj/lkk5/+97a/8ICGP/TFR5/yNpyP8YIe//j1kQ/5qdGf9vkHv/7wDe/8RjU//ve2v/I2nI/xgh7/+l3iH/j1kQ/5Kjj/9MVHn/7wDe/zHWSv9y3lj/MdZC/297Of+ohGP/lMbn/5TG5/+HhXX/iWKj//fvhP/374T/b3s5/6iEY/+Uxuf/1s6c/4eFdf+EpUr/tWMp/8BNYP+ohGP/OXMQ/zFK7/8pTdn/hKVK/4SlSv+1Yyn/u1hE/zlzEP+ohGP/MUrv/zFK7/+EpUr/jELO/w=="},
  {name:"8x4 mix",width:8,height:4,compressed:"PLs+2rdcfzgN3hApf6Ql2D3S7eNiG+4jj+2E2HmYYE8=",rgba:"58OX/9atvf9trjP/Of8I/xh7//9kQnn/772c/7TIi//JSbv/mVvR/964qv/nw5f/iSY4/9vBlv9j1nP/2BG5/22uM/+iWWH/9zml//c5pf+ey4T/28GW/9gRuf/3AMb/786E/9atvf+iWWH/ba4z/7TIi/8Ye2v/2BG5/9gRuf8="},
  {name:"4x8 mix",width:4,height:8,compressed:"Pemc7QzbXA0R+/mIc4yaxz0BTPa3msr4kwptN21/1T4=",rgba:"eXSR/0pra/97jIz/i5iM/21yh/+sr4z/39KM/7h2kP/f0oz/e4yM/3/Cv/9x1Mr/vruM/2Pn1v/GY4T/nJun/3/ucf9W243/a96c/x553f9/7nH/Tbe2/023tv+RU1P/a96c/2venP9NSUn/kVNT/1zKqf+nV1f/vVpa/yFCQv8="}
  ]
};
