"use strict";
// Study material for untethered practice. Locations use rounded capital coordinates.
(() => {
  const regions = {
    Europe: `Albania|Tirana|41.3|19.8
Andorra|Andorra la Vella|42.5|1.5
Austria|Vienna|48.2|16.4
Belarus|Minsk|53.9|27.6
Belgium|Brussels|50.8|4.4
Bosnia and Herzegovina|Sarajevo|43.9|18.4
Bulgaria|Sofia|42.7|23.3
Croatia|Zagreb|45.8|16
Czechia|Prague|50.1|14.4
Denmark|Copenhagen|55.7|12.6
Estonia|Tallinn|59.4|24.8
Finland|Helsinki|60.2|24.9
France|Paris|48.9|2.4
Germany|Berlin|52.5|13.4
Greece|Athens|38|23.7
Hungary|Budapest|47.5|19
Iceland|Reykjavík|64.1|-21.9
Ireland|Dublin|53.3|-6.3
Italy|Rome|41.9|12.5
Latvia|Riga|56.9|24.1
Liechtenstein|Vaduz|47.1|9.5
Lithuania|Vilnius|54.7|25.3
Luxembourg|Luxembourg|49.6|6.1
Malta|Valletta|35.9|14.5
Moldova|Chișinău|47|28.8
Monaco|Monaco|43.7|7.4
Montenegro|Podgorica|42.4|19.3
Netherlands|Amsterdam|52.4|4.9
North Macedonia|Skopje|42|21.4
Norway|Oslo|59.9|10.8
Poland|Warsaw|52.2|21
Portugal|Lisbon|38.7|-9.1
Romania|Bucharest|44.4|26.1
San Marino|San Marino|43.9|12.4
Serbia|Belgrade|44.8|20.5
Slovakia|Bratislava|48.1|17.1
Slovenia|Ljubljana|46.1|14.5
Spain|Madrid|40.4|-3.7
Sweden|Stockholm|59.3|18.1
Ukraine|Kyiv|50.5|30.5
United Kingdom|London|51.5|-0.1
Vatican City|Vatican City|41.9|12.45`,
    Asia: `Afghanistan|Kabul|34.5|69.2
Armenia|Yerevan|40.2|44.5
Azerbaijan|Baku|40.4|49.9
Bahrain|Manama|26.2|50.6
Bangladesh|Dhaka|23.8|90.4
Bhutan|Thimphu|27.5|89.6
Brunei|Bandar Seri Begawan|4.9|114.9
Cambodia|Phnom Penh|11.6|104.9
China|Beijing|39.9|116.4
Cyprus|Nicosia|35.2|33.4
Georgia|Tbilisi|41.7|44.8
India|New Delhi|28.6|77.2
Iran|Tehran|35.7|51.4
Iraq|Baghdad|33.3|44.4
Japan|Tokyo|35.7|139.7
Jordan|Amman|32|35.9
Kazakhstan|Astana|51.2|71.4
Kuwait|Kuwait City|29.4|47.98
Kyrgyzstan|Bishkek|42.9|74.6
Laos|Vientiane|18|102.6
Lebanon|Beirut|33.9|35.5
Malaysia|Kuala Lumpur|3.1|101.7
Maldives|Malé|4.2|73.5
Mongolia|Ulaanbaatar|47.9|106.9
Myanmar|Naypyidaw|19.8|96.1
Nepal|Kathmandu|27.7|85.3
North Korea|Pyongyang|39|125.8
Oman|Muscat|23.6|58.4
Pakistan|Islamabad|33.7|73
Philippines|Manila|14.6|121
Qatar|Doha|25.3|51.5
Saudi Arabia|Riyadh|24.7|46.7
Singapore|Singapore|1.3|103.8
South Korea|Seoul|37.6|127
Syria|Damascus|33.5|36.3
Tajikistan|Dushanbe|38.6|68.8
Thailand|Bangkok|13.8|100.5
Timor-Leste|Dili|-8.6|125.6
Turkmenistan|Ashgabat|37.96|58.3
United Arab Emirates|Abu Dhabi|24.5|54.4
Uzbekistan|Tashkent|41.3|69.3
Vietnam|Hanoi|21|105.8
Yemen|Sanaa|15.4|44.2`,
    Africa: `Algeria|Algiers|36.8|3.1
Angola|Luanda|-8.8|13.2
Benin|Porto-Novo|6.5|2.6
Botswana|Gaborone|-24.6|25.9
Burkina Faso|Ouagadougou|12.4|-1.5
Burundi|Gitega|-3.4|29.9
Cabo Verde|Praia|14.9|-23.5
Cameroon|Yaoundé|3.9|11.5
Central African Republic|Bangui|4.4|18.6
Chad|N'Djamena|12.1|15.1
Comoros|Moroni|-11.7|43.3
Democratic Republic of the Congo|Kinshasa|-4.3|15.3
Republic of the Congo|Brazzaville|-4.3|15.27
Djibouti|Djibouti|11.6|43.1
Egypt|Cairo|30|31.2
Eritrea|Asmara|15.3|38.9
Ethiopia|Addis Ababa|9|38.8
Gabon|Libreville|0.4|9.5
Gambia|Banjul|13.5|-16.6
Ghana|Accra|5.6|-0.2
Guinea|Conakry|9.5|-13.7
Guinea-Bissau|Bissau|11.9|-15.6
Ivory Coast|Yamoussoukro|6.8|-5.3
Kenya|Nairobi|-1.3|36.8
Lesotho|Maseru|-29.3|27.5
Liberia|Monrovia|6.3|-10.8
Libya|Tripoli|32.9|13.2
Madagascar|Antananarivo|-18.9|47.5
Malawi|Lilongwe|-14|33.8
Mali|Bamako|12.6|-8
Mauritania|Nouakchott|18.1|-16
Mauritius|Port Louis|-20.2|57.5
Morocco|Rabat|34|-6.8
Mozambique|Maputo|-26|32.6
Namibia|Windhoek|-22.6|17.1
Niger|Niamey|13.5|2.1
Nigeria|Abuja|9.1|7.5
Rwanda|Kigali|-1.9|30.1
São Tomé and Príncipe|São Tomé|0.3|6.7
Senegal|Dakar|14.7|-17.4
Seychelles|Victoria|-4.6|55.5
Sierra Leone|Freetown|8.5|-13.2
Somalia|Mogadishu|2|45.3
South Sudan|Juba|4.9|31.6
Tanzania|Dodoma|-6.2|35.7
Togo|Lomé|6.1|1.2
Tunisia|Tunis|36.8|10.2
Uganda|Kampala|0.3|32.6
Zambia|Lusaka|-15.4|28.3
Zimbabwe|Harare|-17.8|31`,
    "North America": `Antigua and Barbuda|Saint John's|17.1|-61.8
Bahamas|Nassau|25|-77.4
Barbados|Bridgetown|13.1|-59.6
Belize|Belmopan|17.3|-88.8
Canada|Ottawa|45.4|-75.7
Costa Rica|San José|9.9|-84.1
Cuba|Havana|23.1|-82.4
Dominica|Roseau|15.3|-61.4
Dominican Republic|Santo Domingo|18.5|-69.9
El Salvador|San Salvador|13.7|-89.2
Grenada|Saint George's|12.1|-61.75
Guatemala|Guatemala City|14.6|-90.5
Haiti|Port-au-Prince|18.5|-72.3
Honduras|Tegucigalpa|14.1|-87.2
Jamaica|Kingston|18|-76.8
Mexico|Mexico City|19.4|-99.1
Nicaragua|Managua|12.1|-86.3
Panama|Panama City|9|-79.5
Saint Kitts and Nevis|Basseterre|17.3|-62.7
Saint Lucia|Castries|14|-61
Saint Vincent and the Grenadines|Kingstown|13.2|-61.2
Trinidad and Tobago|Port of Spain|10.7|-61.5
United States|Washington, D.C.|38.9|-77`,
    "South America": `Argentina|Buenos Aires|-34.6|-58.4
Brazil|Brasília|-15.8|-47.9
Chile|Santiago|-33.4|-70.7
Colombia|Bogotá|4.7|-74.1
Ecuador|Quito|-0.2|-78.5
Guyana|Georgetown|6.8|-58.2
Paraguay|Asunción|-25.3|-57.6
Peru|Lima|-12|-77
Suriname|Paramaribo|5.9|-55.2
Uruguay|Montevideo|-34.9|-56.2
Venezuela|Caracas|10.5|-66.9`,
    Oceania: `Australia|Canberra|-35.3|149.1
Fiji|Suva|-18.1|178.4
Kiribati|South Tarawa|1.3|172.98
Marshall Islands|Majuro|7.1|171.4
Micronesia|Palikir|6.9|158.2
New Zealand|Wellington|-41.3|174.8
Palau|Ngerulmud|7.5|134.6
Papua New Guinea|Port Moresby|-9.5|147.2
Samoa|Apia|-13.8|-171.8
Solomon Islands|Honiara|-9.4|160
Tonga|Nukuʻalofa|-21.1|-175.2
Tuvalu|Funafuti|-8.5|179.2
Vanuatu|Port Vila|-17.7|168.3`
  };
  const places = Object.entries(regions).flatMap(([region, text]) => text.split("\n").map(line => {
    const [country, capital, lat, lon] = line.split("|");
    return {country, capital, lat: Number(lat), lon: Number(lon), region};
  }));
  // Point markers give a representative location, including for large natural features.
  const layers = {
    Capitals: places.map(p=>({...p, id:p.country, name:p.capital, detail:p.country})),
    Cities: [
      ["Moscow","Russia",55.8,37.6],["Istanbul","Türkiye",41,29],["Zürich","Switzerland",47.4,8.5],
      ["Cape Town","South Africa",-33.9,18.4],["Khartoum","Sudan",15.6,32.5],["Jakarta","Indonesia",-6.2,106.8],
      ["Colombo","Sri Lanka",6.9,79.9],["La Paz","Bolivia",-16.5,-68.1],["Malabo","Equatorial Guinea",3.8,8.8],
      ["Mbabane","Eswatini",-26.3,31.1],["Osaka","Japan",34.7,135.5],["Sydney","Australia",-33.9,151.2],
      ["New York","United States",40.7,-74],["Shanghai","China",31.2,121.5],["Rio de Janeiro","Brazil",-22.9,-43.2],
      ["Mumbai","India",19.1,72.9],["Barcelona","Spain",41.4,2.2],["Vancouver","Canada",49.3,-123.1],
      ["Los Angeles","United States",34.1,-118.2],["Lagos","Nigeria",6.5,3.4],["Munich","Germany",48.1,11.6]
    ],
    Landmarks: [
      ["Eiffel Tower","France",48.86,2.29],["Machu Picchu","Peru",-13.16,-72.55],["Taj Mahal","India",27.18,78.04],
      ["Great Pyramid of Giza","Egypt",29.98,31.13],["Colosseum","Italy",41.89,12.49],["Angkor Wat","Cambodia",13.41,103.87],
      ["Stonehenge","United Kingdom",51.18,-1.83],["Statue of Liberty","United States",40.69,-74.04],
      ["Sydney Opera House","Australia",-33.86,151.22],["Petra","Jordan",30.33,35.44],["Chichén Itzá","Mexico",20.68,-88.57],
      ["Forbidden City","China",39.92,116.39],["Burj Khalifa","United Arab Emirates",25.2,55.27],
      ["Christ the Redeemer","Brazil",-22.95,-43.21],["Acropolis of Athens","Greece",37.97,23.73],
      ["Borobudur","Indonesia",-7.61,110.2],["Golden Gate Bridge","United States",37.82,-122.48],
      ["Brandenburg Gate","Germany",52.52,13.38],["Himeji Castle","Japan",34.84,134.69]
    ],
    "Physical geography": [
      ["Mount Everest","Himalayas",27.99,86.93],["Kilimanjaro","East Africa",-3.07,37.36],["Aconcagua","Andes",-32.65,-70.01],
      ["Mont Blanc","Alps",45.83,6.86],["Lake Victoria","East Africa",-1,33],["Lake Superior","North America",47.7,-87.5],
      ["Lake Baikal","Siberia",53.5,108],["Caspian Sea","Eurasia",42,51],["Sahara","North Africa",23,13],
      ["Gobi Desert","East Asia",43,105],["Atacama Desert","South America",-24,-69.5],["Amazon rainforest","South America",-4,-63],
      ["Great Barrier Reef","Coral Sea",-18,147],["Grand Canyon","North America",36.1,-112.1],["Mount Fuji","Japan",35.36,138.73],
      ["Victoria Falls","Zambezi River",-17.92,25.86],["Niagara Falls","Niagara River",43.08,-79.07],
      ["Strait of Gibraltar","Atlantic Ocean and Mediterranean Sea",35.96,-5.6],["Bering Strait","Asia and North America",66,-169],
      ["Cape Horn","South America",-55.98,-67.27],["Great Rift Valley","East Africa",-1,36],
      ["Iguazu Falls","South America",-25.7,-54.44],["Black Sea","Eurasia",43,34],["Mount Etna","Sicily",37.75,15]
    ]
  };
  for (const [layer,rows] of Object.entries(layers)) {
    if (layer !== "Capitals") layers[layer]=rows.map(([name,detail,lat,lon])=>({id:name,name,detail,lat,lon}));
  }
  const pins = Object.values(layers).flat();
  const words = `house|Haus|maison|casa|casa
water|Wasser|eau|agua|acqua
book|Buch|livre|libro|libro
bread|Brot|pain|pan|pane
apple|Apfel|pomme|manzana|mela
school|Schule|école|escuela|scuola
friend (male)|Freund|ami|amigo|amico
sun|Sonne|soleil|sol|sole
moon|Mond|lune|luna|luna
tree|Baum|arbre|árbol|albero
morning|Morgen|matin|mañana|mattina
window|Fenster|fenêtre|ventana|finestra
train|Zug|train|tren|treno
dog|Hund|chien|perro|cane
cat|Katze|chat|gato|gatto
red|rot|rouge|rojo|rosso
green|grün|vert|verde|verde
blue|blau|bleu|azul|blu
to read|lesen|lire|leer|leggere
to drink|trinken|boire|beber|bere
to write|schreiben|écrire|escribir|scrivere
to learn|lernen|apprendre|aprender|imparare
to sleep|schlafen|dormir|dormir|dormire
to open|öffnen|ouvrir|abrir|aprire
airport|Flughafen|aéroport|aeropuerto|aeroporto
journey|Reise|voyage|viaje|viaggio
key|Schlüssel|clé|llave|chiave
kitchen|Küche|cuisine|cocina|cucina
cloud|Wolke|nuage|nube|nuvola
mountain|Berg|montagne|montaña|montagna`.split("\n").map(line => line.split("|"));
  const events = [
    [1066,"Battle of Hastings"],[1215,"Magna Carta first sealed"],[1453,"Fall of Constantinople"],
    [1492,"Columbus’s first arrival in the Caribbean"],[1517,"Luther’s Ninety-five Theses"],[1603,"Start of the Tokugawa shogunate"],
    [1776,"US Declaration of Independence adopted"],[1789,"Storming of the Bastille"],[1804,"Haitian independence declared"],
    [1815,"Battle of Waterloo"],[1848,"Start of the March Revolution in the German states"],[1868,"Meiji Restoration"],
    [1871,"German Empire proclaimed at Versailles"],[1914,"Outbreak of World War I"],[1918,"Armistice ending fighting on the Western Front"],
    [1929,"Wall Street crash"],[1945,"United Nations founded"],[1947,"India gained independence"],[1957,"Sputnik 1 launch"],
    [1960,"Nigerian independence"],[1969,"First crewed Moon landing"],[1989,"Fall of the Berlin Wall"],[1990,"German reunification"],
    [1994,"South Africa’s first elections with universal adult suffrage"],[2002,"Euro banknotes and coins entered circulation"]
  ];
  const terms = {
    Biology: [
      ["Nucleus","Houses most DNA in a typical animal cell","Cells"],["Mitochondrion","Organelle where aerobic respiration produces most ATP","Cells"],
      ["Ribosome","Builds proteins by linking amino acids","Cells"],["Chloroplast","Organelle that captures sunlight for photosynthesis","Cells"],
      ["Cell membrane","Controls movement into and out of a cell","Cells"],["Cell wall","Rigid cellulose layer around a plant cell","Cells"],
      ["Osmosis","Net water movement across a selectively permeable membrane towards higher solute concentration","Transport"],
      ["Diffusion","Net movement of particles down a concentration gradient","Transport"],["Xylem","Carries water from plant roots to leaves","Plants"],
      ["Phloem","Transports sugars through a plant","Plants"],["Stomata","Small pores that allow gas exchange in leaves","Plants"],
      ["Chlorophyll","Green pigment that absorbs light for photosynthesis","Plants"],["Producers","Organisms that make organic matter from inorganic sources","Ecology"],
      ["Decomposers","Organisms that break down dead material and recycle nutrients","Ecology"],["Habitat","The place where an organism lives","Ecology"],
      ["Population","Members of one species living in the same area","Ecology"],["Ecosystem","A community together with its physical environment","Ecology"],
      ["Herbivore","Animal that feeds on plants","Ecology"],["Respiration","Cellular process that releases energy from nutrients","Cells"],
      ["Pollination","Transfer of pollen from anther to stigma","Plants"]
    ],
    Physics: [
      ["Newton","SI unit of force","Units"],["Joule","SI unit of energy","Units"],["Watt","SI unit of power","Units"],
      ["Pascal","SI unit of pressure","Units"],["Hertz","SI unit of frequency","Units"],["Ampere","SI base unit of electric current","Units"],
      ["Volt","SI unit of potential difference","Units"],["Ohm","SI unit of electrical resistance","Units"],
      ["Momentum","Mass multiplied by velocity","Mechanics"],["Speed","Distance travelled per unit time","Mechanics"],
      ["Acceleration","Rate of change of velocity","Mechanics"],["Density","Mass divided by volume","Mechanics"],
      ["Power","Rate of energy transfer","Energy"],["Kinetic energy","Energy of motion","Energy"],["Conduction","Thermal transfer through a solid without bulk flow","Energy"],
      ["Convection","Thermal transfer by bulk movement of fluid","Energy"],["Wavelength","Distance between successive wave crests","Waves"],
      ["Amplitude","Maximum displacement from equilibrium","Waves"],["Frequency","Number of cycles per second","Waves"],["Period","Time taken for one complete oscillation","Waves"]
    ]
  };
  const languages = {German:"de-DE", French:"fr-FR", Spanish:"es-ES", Italian:"it-IT"};
  const data = { places, layers, pins, words, events, terms, languages };
  if (typeof module !== "undefined") module.exports = data;
  else window.LearningData = data;
})();
