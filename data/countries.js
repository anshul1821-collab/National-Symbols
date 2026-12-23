/**
 * Symbols of the World — Modular Country Database
 *
 * Adding a new country:
 * Append a new object following the schema below to `COUNTRIES_DATA`.
 *
 * Symbol status values (for strict educational accuracy):
 * - "official"    : Officially designated by law or government decree
 * - "traditional" : Widely recognized historical, cultural, or traditional emblem (no single law)
 * - "popular"     : Popular / de facto symbol (widely used, e.g. on Coat of Arms or public vote)
 * - "none"        : Not officially designated (excluded from corresponding Match categories)
 */

const STATUS_META = {
  official: {
    label: "Official",
    pillClass: "badge-official",
    icon: "✓"
  },
  traditional: {
    label: "Traditional Symbol",
    pillClass: "badge-traditional",
    icon: "✦"
  },
  popular: {
    label: "Popular Symbol",
    pillClass: "badge-popular",
    icon: "★"
  },
  none: {
    label: "Not officially designated",
    pillClass: "badge-none",
    icon: "○"
  }
};

const COUNTRIES_DATA = [
  {
    id: "india",
    isoCode: "IND",
    name: "India",
    capital: "New Delhi",
    continent: "Asia",
    lat: 20.59,
    lon: 78.96,
    exploroMessage: "Yay! We found India! Let's discover its amazing symbols!",
    accentColor: "#FF9F43",
    cardBg: "#FFF3E0",
    tagline: "Land of colours, peacocks, and tigers!",
    flag: {
      name: "Indian Tricolour",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/flags/india.svg",
      description:
        "The flag has three stripes: saffron for courage, white for peace, and green for growth. In the middle is a blue wheel with 24 spokes called the Ashoka Chakra."
    },
    animal: {
      name: "Bengal Tiger",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/symbols/tiger.jpg",
      description:
        "A powerful big cat with orange fur and black stripes. It was named India's official national animal in 1973 to celebrate strength and protect tigers."
    },
    bird: {
      name: "Indian Peacock",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/symbols/peacock.jpg",
      description:
        "A bright blue bird famous for its huge, sparkling tail feathers shaped like a fan. It became India's official national bird in 1963."
    },
    flower: {
      name: "Lotus",
      status: "popular",
      statusLabel: "Widely Recognized",
      image: "assets/images/symbols/lotus.svg",
      description:
        "A beautiful pink water flower that grows clean and bright in muddy ponds. It appears on India's official government portals and State Emblem, though no separate law formally declared it."
    },
    facts: [
      "The blue wheel on India's flag is called the Ashoka Chakra and has 24 spokes.",
      "India is home to more than half of the world's wild tigers.",
      "A peacock's colourful tail feathers can grow over 1.5 metres long!"
    ]
  },
  {
    id: "usa",
    isoCode: "USA",
    name: "United States",
    capital: "Washington, D.C.",
    continent: "North America",
    lat: 39.83,
    lon: -98.58,
    exploroMessage: "Whoa, we landed in the United States! Let's spot its eagle and stars!",
    accentColor: "#5C9CE6",
    cardBg: "#EBF4FF",
    tagline: "Soaring eagles and fifty twinkling stars!",
    flag: {
      name: "Stars and Stripes",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/flags/usa.svg",
      description:
        "It has 50 white stars—one for each state—and 13 red-and-white stripes for the very first 13 states."
    },
    animal: {
      name: "American Bison",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/symbols/bison.jpg",
      description:
        "A huge, shaggy animal with strong shoulders and curved horns. It became the official national mammal of the United States in 2016."
    },
    bird: {
      name: "Bald Eagle",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/symbols/bald-eagle.jpg",
      description:
        "A soaring bird with a snowy white head and yellow beak—it isn't really bald! It has been on the Great Seal since 1782 and is the official national bird."
    },
    flower: {
      name: "Rose",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/symbols/rose.svg",
      description:
        "A sweet-smelling flower that grows in red, pink, yellow, and white. It became the official national flower of the United States in 1986."
    },
    facts: [
      "Count the stars on the flag—there are 50 stars for 50 states!",
      "American bison can run surprisingly fast, up to 55 km per hour.",
      "The word 'bald' in Bald Eagle comes from an old word meaning 'white-headed'."
    ]
  },
  {
    id: "canada",
    isoCode: "CAN",
    name: "Canada",
    capital: "Ottawa",
    continent: "North America",
    lat: 56.13,
    lon: -106.35,
    exploroMessage: "Hello, Canada! Ready to discover its maple leaf and busy beaver?",
    accentColor: "#FF6B6B",
    cardBg: "#FFEBEB",
    tagline: "Maple leaves, busy beavers, and snowy forests!",
    flag: {
      name: "Maple Leaf Flag",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/flags/canada.svg",
      description:
        "Two bright red bars frame a white centre with a big 11-pointed red maple leaf. Canada is famous for its sweet maple syrup!"
    },
    animal: {
      name: "Beaver",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/symbols/beaver.svg",
      description:
        "A clever, hard-working animal with a flat tail that builds cozy wooden dams across streams. It became Canada's official national symbol in 1975."
    },
    bird: {
      name: "Canada Goose",
      status: "popular",
      statusLabel: "Popular Symbol",
      image: "assets/images/symbols/canada-goose.jpg",
      description:
        "Canada does not have an official national bird by law, so the Canada Goose is a popular bird symbol! It flies in giant V-shapes across the sky."
    },
    flower: {
      name: "Bunchberry",
      status: "popular",
      statusLabel: "Popular Symbol",
      image: "assets/images/symbols/bunchberry.svg",
      description:
        "Canada has no official national flower. Bunchberry is a popular unofficial floral emblem with tiny white petals and bright red berries."
    },
    facts: [
      "Beavers' front teeth never stop growing—chewing wood keeps them trim!",
      "Canada has more lakes than all the other countries in the world put together.",
      "The maple leaf on Canada's flag has exactly 11 points."
    ]
  },
  {
    id: "australia",
    isoCode: "AUS",
    name: "Australia",
    capital: "Canberra",
    continent: "Oceania",
    lat: -25.27,
    lon: 133.78,
    exploroMessage: "G'day from Australia! Let's explore kangaroos and golden blooms!",
    accentColor: "#F4B942",
    cardBg: "#FFF8E1",
    tagline: "Sunny beaches, hopping kangaroos, and golden blooms!",
    flag: {
      name: "Australian National Flag",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/flags/australia.svg",
      description:
        "A deep blue flag showing the Union Jack, a big seven-pointed Commonwealth Star, and five bright stars called the Southern Cross."
    },
    animal: {
      name: "Red Kangaroo",
      status: "popular",
      statusLabel: "Popular Symbol",
      image: "assets/images/symbols/kangaroo.jpg",
      description:
        "The world's largest hopping animal! It is not named by law, but it is Australia's famous popular animal emblem and appears on its Coat of Arms."
    },
    bird: {
      name: "Emu",
      status: "popular",
      statusLabel: "Popular Symbol",
      image: "assets/images/symbols/emu.svg",
      description:
        "A very tall bird that cannot fly, but runs fast on long legs. It appears on Australia's Coat of Arms as a popular national bird symbol."
    },
    flower: {
      name: "Golden Wattle",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/symbols/golden-wattle.svg",
      description:
        "Clusters of fluffy, bright yellow pom-pom blossoms! It was proclaimed Australia's official national flower in 1988."
    },
    facts: [
      "Both the kangaroo and the emu appear on Australia's Coat of Arms because neither easily walks backwards!",
      "Golden Wattle blooms give Australia its national green-and-gold colours.",
      "Australia is both a country and a continent surrounded by oceans."
    ]
  },
  {
    id: "japan",
    isoCode: "JPN",
    name: "Japan",
    capital: "Tokyo",
    continent: "Asia",
    lat: 36.2,
    lon: 138.25,
    exploroMessage: "Look! We're visiting Japan! I wonder what we'll discover!",
    accentColor: "#F08CAE",
    cardBg: "#FFF0F5",
    tagline: "Cherry blossoms, rising sun, and playful snow monkeys!",
    flag: {
      name: "Hinomaru",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/flags/japan.svg",
      description:
        "A clean white flag with a bold red circle in the centre. Its name means 'circle of the sun' because Japan is called the Land of the Rising Sun."
    },
    animal: {
      name: "Japanese Macaque",
      status: "popular",
      statusLabel: "Popular Symbol",
      image: "assets/images/symbols/macaque.jpg",
      description:
        "Also called the Snow Monkey, this cute monkey loves warming up in steamy hot springs during winter! Japan has no single national mammal by law."
    },
    bird: {
      name: "Green Pheasant",
      status: "traditional",
      statusLabel: "Traditional Symbol",
      image: "assets/images/symbols/green-pheasant.svg",
      description:
        "A shimmering dark-green bird with a red face and long tail. It was chosen as Japan's bird symbol by bird experts in 1947."
    },
    flower: {
      name: "Cherry Blossom",
      status: "traditional",
      statusLabel: "Cultural Symbol",
      image: "assets/images/symbols/cherry-blossom.svg",
      description:
        "Known as Sakura, these soft pink spring flowers are Japan's cherished cultural flower symbol. Japan has no single flower named by law."
    },
    facts: [
      "In spring, families in Japan picnic under blooming cherry trees—this is called 'Hanami'.",
      "Snow monkeys live further north than any other wild monkey in the world.",
      "Japan is made up of more than 14,000 islands!"
    ]
  },
  {
    id: "china",
    isoCode: "CHN",
    name: "China",
    capital: "Beijing",
    continent: "Asia",
    lat: 35.86,
    lon: 104.2,
    exploroMessage: "Ni hao, China! Let's discover cuddly pandas and graceful cranes!",
    accentColor: "#E55353",
    cardBg: "#FFEDED",
    tagline: "Bamboo forests, cuddly pandas, and graceful cranes!",
    flag: {
      name: "Five-star Red Flag",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/flags/china.svg",
      description:
        "A bright red flag with one large golden star and four smaller golden stars beside it in the top-left corner."
    },
    animal: {
      name: "Giant Panda",
      status: "popular",
      statusLabel: "Popular Symbol",
      image: "assets/images/symbols/panda.jpg",
      description:
        "A gentle black-and-white bear that loves munching crunchy bamboo. Though not named by a specific law, it is China's beloved national animal symbol."
    },
    bird: {
      name: "Red-crowned Crane",
      status: "traditional",
      statusLabel: "Cultural Symbol",
      image: "assets/images/symbols/red-crowned-crane.jpg",
      description:
        "A tall, graceful white bird with a bright red cap on its head. It is a famous cultural symbol of peace and long life in China."
    },
    flower: {
      name: "Peony",
      status: "traditional",
      statusLabel: "Traditional Symbol",
      image: "assets/images/symbols/peony.svg",
      description:
        "A big, fluffy pink flower with layers of soft petals. China has no single official flower by law, so the Peony is loved as a traditional symbol."
    },
    facts: [
      "A giant panda can spend up to 12 hours a day happily eating bamboo!",
      "Red-crowned cranes are famous for doing joyful jumping dances together.",
      "The Great Wall of China is one of the longest things ever built by people."
    ]
  },
  {
    id: "brazil",
    isoCode: "BRA",
    name: "Brazil",
    capital: "Brasília",
    continent: "South America",
    lat: -14.24,
    lon: -51.93,
    exploroMessage: "Welcome to Brazil! Ready to explore?",
    accentColor: "#2ECC71",
    cardBg: "#E9FBF0",
    tagline: "Rainforest wonders, singing thrushes, and spotted jaguars!",
    flag: {
      name: "Brazilian National Flag",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/flags/brazil.svg",
      description:
        "A green flag with a bright yellow diamond and a starry blue sky globe in the centre—celebrating Brazil's lush forests and sunny skies."
    },
    animal: {
      name: "Jaguar",
      status: "popular",
      statusLabel: "Wildlife Symbol",
      image: "assets/images/symbols/jaguar.svg",
      description:
        "A strong golden cat covered in dark ring-shaped spots called rosettes. Brazil has no law-named animal, so the jaguar is its famous wildlife symbol."
    },
    bird: {
      name: "Rufous-bellied Thrush",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/symbols/thrush.jpg",
      description:
        "A cheerful brown bird with a warm orange belly and a sweet, musical song. It became Brazil's official national bird in 2002."
    },
    flower: {
      name: "Cattleya labiata",
      status: "traditional",
      statusLabel: "Traditional Symbol",
      image: "assets/images/symbols/cattleya.svg",
      description:
        "A bright purple-and-pink orchid nicknamed the Queen of Orchids. Brazil has no official flower by law; this orchid is a traditional floral symbol."
    },
    facts: [
      "Unlike most big cats, jaguars love swimming in rivers and lakes!",
      "The Amazon Rainforest—the largest tropical rainforest on Earth—mostly grows in Brazil.",
      "The Rufous-bellied Thrush is called 'Sabiá-laranjeira' in Brazil."
    ]
  },
  {
    id: "france",
    isoCode: "FRA",
    name: "France",
    capital: "Paris",
    continent: "Europe",
    lat: 46.23,
    lon: 2.21,
    exploroMessage: "Bonjour, France! Let's discover its tricolour and proud rooster!",
    accentColor: "#6384F2",
    cardBg: "#EEF2FF",
    tagline: "Historic charm, tricolour stripes, and the proud rooster!",
    flag: {
      name: "French Tricolour",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/flags/france.svg",
      description:
        "Three equal vertical stripes of blue, white, and red. It is one of the most famous and oldest tricolour flags in the world."
    },
    animal: {
      name: "Gallic Rooster",
      status: "traditional",
      statusLabel: "Traditional Symbol",
      image: "assets/images/symbols/rooster.svg",
      description:
        "A bright, proud rooster that has been a traditional emblem of France for hundreds of years. You can often see it on French sports shirts!"
    },
    bird: {
      name: "Gallic Rooster",
      status: "traditional",
      statusLabel: "Traditional Symbol",
      image: "assets/images/symbols/rooster.svg",
      description:
        "Although France has no official wild national bird by law, the Gallic Rooster is its famous traditional feathered emblem—known for courage and proudly worn on French sports jerseys."
    },
    flower: {
      name: "Iris",
      status: "traditional",
      statusLabel: "Traditional Symbol",
      image: "assets/images/symbols/iris.svg",
      description:
        "A graceful purple-and-gold flower that inspired France's historic royal emblem, the fleur-de-lis. It is remembered as a traditional floral symbol of France."
    },
    facts: [
      "The famous Eiffel Tower in Paris is over 300 metres tall!",
      "France is shaped a bit like a six-sided polygon—a hexagon.",
      "The Gallic Rooster stands for bravery and pride in French tradition."
    ]
  },
  {
    id: "uk",
    isoCode: "GBR",
    name: "United Kingdom",
    capital: "London",
    continent: "Europe",
    lat: 55.38,
    lon: -3.44,
    exploroMessage: "Hello, United Kingdom! Let's see the Union Jack and royal lion!",
    accentColor: "#9B7EDE",
    cardBg: "#F3EFFF",
    tagline: "Royal lions, historic castles, and the Union Jack!",
    flag: {
      name: "Union Jack",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/flags/uk.svg",
      description:
        "A red, white, and blue flag that mixes three crosses together: St George's Cross, St Andrew's Cross, and St Patrick's Cross."
    },
    animal: {
      name: "Lion",
      status: "traditional",
      statusLabel: "Traditional Symbol",
      image: "assets/images/symbols/lion.jpg",
      description:
        "A mighty big cat with a golden mane. The lion is not named by a modern law, but it is a famous traditional emblem on royal crests and coats of arms."
    },
    bird: {
      name: "European Robin",
      status: "popular",
      statusLabel: "Popular Symbol",
      image: "assets/images/symbols/robin.svg",
      description:
        "A cheerful little songbird with a bright orange-red chest. The United Kingdom has no official national bird by law, and the European Robin won Britain's national bird vote!"
    },
    flower: {
      name: "Red Rose",
      status: "traditional",
      statusLabel: "Traditional Symbol",
      image: "assets/images/symbols/rose.svg",
      description:
        "A famous crimson garden flower loved across England. The UK has no single official flower—Scotland uses the thistle, Wales the daffodil, and Northern Ireland the shamrock."
    },
    facts: [
      "The United Kingdom includes four nations: England, Scotland, Wales, and Northern Ireland.",
      "London's famous clock tower holds a giant bell nicknamed Big Ben!",
      "The Union Jack combines three different historic flags into one design."
    ]
  },
  {
    id: "south-africa",
    isoCode: "ZAF",
    name: "South Africa",
    capital: "Pretoria",
    capitalNote: "Executive capital; Cape Town: legislative, Bloemfontein: judicial",
    continent: "Africa",
    lat: -30.56,
    lon: 22.94,
    exploroMessage: "Sawubona, South Africa! Wait till you see its rainbow flag and springbok!",
    accentColor: "#26A69A",
    cardBg: "#E6F7F5",
    tagline: "Rainbow flag, leaping springboks, and giant proteas!",
    flag: {
      name: "South African National Flag",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/flags/south-africa.svg",
      description:
        "A joyful six-colour flag with a green Y-shape in the middle, standing for different paths coming together as one rainbow nation."
    },
    animal: {
      name: "Springbok",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/symbols/springbok.jpg",
      description:
        "A graceful, speedy antelope famous for springing high into the air! It is the official national animal of South Africa."
    },
    bird: {
      name: "Blue Crane",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/symbols/blue-crane.svg",
      description:
        "An elegant pale blue-grey bird with long, flowing wing feathers. It is South Africa's official national bird."
    },
    flower: {
      name: "King Protea",
      status: "official",
      statusLabel: "Official",
      image: "assets/images/symbols/king-protea.svg",
      description:
        "A dramatic pink-and-cream crown-shaped flower that can grow as wide as a dinner plate! It is South Africa's official national flower."
    },
    facts: [
      "South Africa is special—it has three capital cities! Pretoria is the executive capital.",
      "A springbok can leap up to 2 metres straight into the air when excited!",
      "The King Protea gets its name because it looks like a royal crown."
    ]
  }
];

const BADGES_DATA = [
  {
    id: "world-explorer",
    name: "World Explorer",
    icon: "🌍",
    description: "Explore 5 different countries!",
    color: "#65C7F2"
  },
  {
    id: "flag-master",
    name: "Flag Master",
    icon: "🚩",
    description: "Complete the Match the Flags game!",
    color: "#FF8A80"
  },
  {
    id: "animal-expert",
    name: "Animal Expert",
    icon: "🐾",
    description: "Complete the Match the Animals game!",
    color: "#FFD166"
  },
  {
    id: "bird-buddy",
    name: "Bird Buddy",
    icon: "🦜",
    description: "Complete the Match the Birds game!",
    color: "#A8E6CF"
  },
  {
    id: "geography-champion",
    name: "Geography Champion",
    icon: "🏆",
    description: "Score 70+ in the World Challenge!",
    color: "#CDB4DB"
  }
];

// Expose globally for vanilla JS compatibility (including file:// protocol)
window.COUNTRIES_DATA = COUNTRIES_DATA;
window.STATUS_META = STATUS_META;
window.BADGES_DATA = BADGES_DATA;
