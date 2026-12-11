export type PathogenClass = "virus" | "bacterium" | "parasite";
export type RepurposingPack = { key:string; name:string; pathogenClass:PathogenClass; compounds:string[]; description:string };
export const REPURPOSING_PACKS: Record<string,RepurposingPack> = {
 broad_spectrum_antivirals:{key:"broad_spectrum_antivirals",name:"Broad-Spectrum Antivirals",pathogenClass:"virus",description:"Approved or clinically studied antiviral candidates; suitability is pathogen-specific and not implied by inclusion.",compounds:["Remdesivir","Favipiravir","Galidesivir","Ribavirin","Molnupiravir","Nirmatrelvir","Ritonavir","Lopinavir","Toremifene","Chloroquine","Hydroxychloroquine","Nitazoxanide","Ivermectin","Umifenovir","Sofosbuvir","Baloxavir marboxil","Oseltamivir","Acyclovir","Ganciclovir","Cidofovir","Tenofovir","Lamivudine","Efavirenz","Dolutegravir","Darunavir"]},
 antimalarial_antiparasitic_panel:{key:"antimalarial_antiparasitic_panel",name:"Antimalarial & Antiparasitics",pathogenClass:"parasite",description:"Antiparasitic and antifolate reference compounds; check species and life-stage relevance.",compounds:["Pyrimethamine","Cycloguanil","Proguanil","Chloroquine","Amodiaquine","Piperaquine","Mefloquine","Lumefantrine","Quinine","Artesunate","Artemether","Dihydroartemisinin","Atovaquone","Sulfadoxine","Doxycycline","Primaquine","Tafenoquine","Halofantrine","Praziquantel","Albendazole"]},
 who_essential_antibacterials:{key:"who_essential_antibacterials",name:"WHO Essential Antibacterials",pathogenClass:"bacterium",description:"Antibacterial reference panel; spectrum, resistance and clinical context must be assessed for each organism.",compounds:["Ciprofloxacin","Levofloxacin","Moxifloxacin","Amoxicillin","Ampicillin","Ceftriaxone","Meropenem","Azithromycin","Erythromycin","Clarithromycin","Doxycycline","Tetracycline","Gentamicin","Amikacin","Linezolid","Vancomycin","Rifampicin","Isoniazid","Metronidazole","Trimethoprim"]}
};
export async function resolvePubChem(name:string) {
 const url="https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/"+encodeURIComponent(name)+"/property/CanonicalSMILES,IsomericSMILES,MolecularFormula,MolecularWeight,InChIKey/JSON";
 const res=await fetch(url,{next:{revalidate:86400}});
 if(!res.ok) return {name,verified:false,cid:null,canonicalSmiles:null,isomericSmiles:null};
 const data=await res.json();
 const row=data.PropertyTable?.Properties?.[0];
 return row?{name,verified:true,cid:row.CID,canonicalSmiles:row.CanonicalSMILES??null,isomericSmiles:row.IsomericSMILES??null,inchiKey:row.InChIKey??null,molecularFormula:row.MolecularFormula??null,molecularWeight:row.MolecularWeight??null}:{name,verified:false,cid:null,canonicalSmiles:null,isomericSmiles:null};
}
