const size={label:"M",priceKrw:55000,referenceCm:{waist:35,hip:46,thigh:29,rise:29,hem:21,length:99}};
const base={brand:"합성 브랜드",name:"합성 데님",audience:"women",pantsType:"denim",tableVersion:"example-v1",
  unit:"cm",flatConfirmed:true,table:"M 허리단면 35 엉덩이단면 46 허벅지단면 29 밑위 29 밑단단면 21 총장 99",
  sizes:[size],elapsedSeconds:null};
export const pilotExample={version:1,mode:"synthetic",feedKey:"synthetic-pilot",permission:null,products:[
  {...base,productId:"example-1",url:"https://example.invalid/denim/1"},
  {...base,productId:"example-2",url:"https://example.invalid/denim/2",table:"M 허리단면 35 밑위 29 총장 99"},
  {...base,productId:"example-3",url:"https://example.invalid/denim/3",sizes:[{...size,referenceCm:{...size.referenceCm,waist:36}}]},
  {...base,productId:"example-4",url:"https://example.invalid/denim/4",table:null,sizes:[]},
  {...base,productId:"example-5",url:"https://example.invalid/denim/5",flatConfirmed:false},
]};
